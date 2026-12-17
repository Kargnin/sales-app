import { useState, useCallback, useRef, useEffect, Component } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Keyboard,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { AnyZodObject } from "zod";
import { ApiError, UnconfirmedCommandError } from "../../lib/http";
import { useOnline } from "../../hooks/useOnline";
import { useForm, FormProvider } from "react-hook-form";
import type { UseFormReturn, FieldValues } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Text } from "../ui/text";
import { Button } from "../ui/button";
import { useThemeColor } from "../ui/use-theme-color";
import { WizardStepIndicator } from "./WizardStepIndicator";
import { WizardExitGuard } from "./wizard-exit-guard";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface WizardStep {
  key: string;
  title: string;
  /** The step UI. Calls `onDataChange` to feed data back to the wizard. */
  component: React.FC<{
    onDataChange: (data: Record<string, any>) => void;
    isSubmitting: boolean;
    /** Per-field validation errors from the last validate + continue attempt. */
    fieldErrors: Record<string, string>;
    /** Previously accumulated data so the step can restore state on remount. */
    initialData: Record<string, any>;
  }>;
  /** Optional Zod schema validated when the user taps "Continue". */
  validationSchema?: AnyZodObject;
}

export interface WizardConfig {
  steps: WizardStep[];
  /** Title shown in the wizard header bar. */
  title: string;
  /** Called when the user submits the final step. Receives all accumulated data.
   *  Returns the ID of the created entity. */
  onComplete: (data: Record<string, any>) => Promise<string>;
  /** Explain where to check for a result if leaving loses a retry ID. */
  unconfirmedExitWarning?: string;
  /** Called when the user taps the close button. Typically `router.back()`. */
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface WizardProps {
  config: WizardConfig;
}

// ---------------------------------------------------------------------------
// Error boundary (catches rendering crashes inside step components)
// ---------------------------------------------------------------------------

interface ErrorBoundaryProps {
  children: React.ReactNode;
  onClose: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class StepErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <View className="flex-1 items-center justify-center py-8 px-4">
          <Ionicons name="alert-circle-outline" size={40} color="#848281" />
          <Text variant="body" color="ash" className="text-center mt-3">
            Something went wrong while rendering this step.
          </Text>
          <View className="mt-4">
            <Button variant="secondary" onPress={this.props.onClose}>
              Close Wizard
            </Button>
          </View>
        </View>
      );
    }

    return this.props.children;
  }
}

// ---------------------------------------------------------------------------
// Inner: per-step FormProvider wrapper
// ---------------------------------------------------------------------------

/**
 * Holds the react-hook-form `useForm` instance for the current step.
 * The `key` prop on this component forces a fresh `useForm` each time the
 * step changes, so `defaultValues` and `resolver` always match the active step.
 */
function WizardStepWrapper({
  step,
  initialData,
  children,
  onFormReady,
}: {
  step: WizardStep;
  initialData: Record<string, any>;
  children: React.ReactNode;
  onFormReady: (form: UseFormReturn<FieldValues> | null) => void;
}) {
  const methods = useForm({
    defaultValues: initialData,
    resolver: step.validationSchema
      ? zodResolver(step.validationSchema)
      : undefined,
  });

  useEffect(() => {
    onFormReady(methods);
    return () => {
      onFormReady(null);
    };
  }, [methods, onFormReady]);

  return <FormProvider {...methods}>{children}</FormProvider>;
}

// ---------------------------------------------------------------------------
// Wizard
// ---------------------------------------------------------------------------

/**
 * A generic, reusable multi-step wizard shell.
 *
 * Renders a header with close button, step indicator, the active step's
 * component, and a bottom navigation bar (Back / Continue-or-Submit).
 *
 * Handles:
 *  - Step-by-step navigation with optional per-step Zod validation
 *    (powered by react-hook-form + zodResolver)
 *  - Submission via `onComplete` with loading state
 *  - Error display when submission fails
 *  - Error boundary for step-rendering crashes
 *  - Reduced motion is automatically respected (no step-transition animations)
 */
export function Wizard({ config }: WizardProps) {
  const { steps, title, onComplete, onClose } = config;
  const insets = useSafeAreaInsets();
  const iconColor = useThemeColor("graphite");

  // ----- state -----
  const [currentStep, setCurrentStep] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [retryOnly, setRetryOnly] = useState(false);
  const online = useOnline();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const dataRef = useRef<Record<string, any>>({});

  // react-hook-form methods for the current step (set by WizardStepWrapper)
  const formRef = useRef<UseFormReturn<FieldValues> | null>(null);
  const [serverFields, setServerFields] = useState<ApiError["fields"]>();
  const handleFormReady = useCallback(
    (form: UseFormReturn<FieldValues> | null) => {
      formRef.current = form;
      if (form && serverFields) {
        for (const [name, messages] of Object.entries(serverFields)) {
          form.setError(name, { message: messages.join(" ") });
        }
      }
    },
    [serverFields],
  );

  // ----- derived -----
  const isLastStep = currentStep === steps.length - 1;
  const currentStepConfig = steps[currentStep];

  // ----- handlers -----
  const handleDataChange = useCallback((newData: Record<string, any>) => {
    dataRef.current = { ...dataRef.current, ...newData };
    setSubmitError(null);
  }, []);

  const handleBack = useCallback(() => {
    Keyboard.dismiss();
    if (formRef.current) {
      dataRef.current = { ...dataRef.current, ...formRef.current.getValues() };
    }
    setCurrentStep((prev) => Math.max(0, prev - 1));
    setSubmitError(null);
  }, []);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleNext = useCallback(async () => {
    // 1. Validate current step via react-hook-form
    const form = formRef.current;
    if (form) {
      const isValid = await form.trigger(undefined, { shouldFocus: true });
      if (!isValid) return;

      // Merge validated data into the accumulator
      const stepData = form.getValues();
      dataRef.current = { ...dataRef.current, ...stepData };
    }

    // 2. Submit on the last step, otherwise advance
    Keyboard.dismiss();
    if (isLastStep) {
      setIsSubmitting(true);
      setServerFields(undefined);
      setSubmitError(null);
      try {
        await onComplete(dataRef.current);
        onClose();
      } catch (err) {
        if (isMountedRef.current) {
          // A changed draft would start a new command and may create a
          // duplicate. Retry the original until the server resolves it.
          if (err instanceof UnconfirmedCommandError) setRetryOnly(true);
          if (err instanceof ApiError) setRetryOnly(false);
          if (err instanceof ApiError && err.fields) {
            const fields = Object.keys(err.fields);
            const index = steps.findIndex((step) =>
              fields.some(
                (field) => step.validationSchema?.shape[field.split(".")[0]],
              ),
            );
            setServerFields(err.fields);
            if (index >= 0) setCurrentStep(index);
          }
          const message =
            err instanceof Error
              ? err.message
              : "Something went wrong. Please try again.";
          setSubmitError(message);
        }
      } finally {
        if (isMountedRef.current) {
          setIsSubmitting(false);
        }
      }
    } else {
      setCurrentStep((prev) => prev + 1);
    }
  }, [isLastStep, onComplete, onClose, steps]);

  // ----- guard (should never happen, but keep TS happy) -----
  if (!currentStepConfig) {
    return null;
  }

  const ActiveStepComponent = currentStepConfig.component;
  const continueLabel = isLastStep ? "Submit" : "Continue";
  const showBackButton = currentStep > 0;
  const locked = isSubmitting || retryOnly;
  const back = retryOnly ? onClose : handleBack;

  return (
    <KeyboardAvoidingView
      behavior="padding"
      className="flex-1 bg-canvas"
      style={{ paddingTop: insets.top }}
    >
      {locked && config.unconfirmedExitWarning && (
        <WizardExitGuard
          pending={isSubmitting}
          message={config.unconfirmedExitWarning}
          onClose={onClose}
        />
      )}
      {/* ---- Header ---- */}
      <View className="flex-row items-center justify-between px-4 py-3 border-b border-stone-border bg-surface">
        {showBackButton ? (
          <TouchableOpacity
            onPress={back}
            disabled={isSubmitting}
            className="w-[48px] h-[48px] rounded-full items-center justify-center bg-surface-recessed"
            accessibilityLabel={
              retryOnly ? "Leave wizard" : "Go back to previous step"
            }
            accessibilityRole="button"
          >
            <Ionicons name="chevron-back" size={20} color={iconColor} />
          </TouchableOpacity>
        ) : (
          <View className="w-[48px]" />
        )}
        <Text
          role="heading"
          variant="heading-sm"
          color="charcoal"
          className="flex-1 text-center mx-2"
        >
          {title}
        </Text>
        <TouchableOpacity
          onPress={onClose}
          disabled={isSubmitting}
          className="w-[48px] h-[48px] rounded-full items-center justify-center bg-surface-recessed"
          accessibilityLabel="Close wizard"
          accessibilityRole="button"
        >
          <Ionicons name="close" size={18} color={iconColor} />
        </TouchableOpacity>
      </View>

      {/* ---- Step indicator ---- */}
      <WizardStepIndicator steps={steps} currentStep={currentStep} />

      {/* ---- Step content ---- */}
      <ScrollView
        className="flex-1"
        key={currentStep}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 16, paddingHorizontal: 16 }}
      >
        <View className="w-full max-w-xl self-center">
          <Text
            variant="caption"
            className="mt-2"
            accessibilityLiveRegion="polite"
          >
            Step {currentStep + 1} of {steps.length}
          </Text>
          <WizardStepWrapper
            step={currentStepConfig}
            initialData={dataRef.current}
            onFormReady={handleFormReady}
          >
            <StepErrorBoundary onClose={onClose}>
              <ActiveStepComponent
                isSubmitting={locked}
                onDataChange={handleDataChange}
                fieldErrors={{}}
                initialData={dataRef.current}
              />
            </StepErrorBoundary>
          </WizardStepWrapper>
        </View>
      </ScrollView>

      {/* ---- Submission error banner ---- */}
      {!online ? (
        <Text className="px-4 pb-2 text-center" role="alert">
          You’re offline. Reconnect to submit.
        </Text>
      ) : (
        submitError && (
          <View className="mx-4 mb-2 p-3 rounded-10 bg-mascot-peach border border-ember-orange/20">
            <Text
              role="alert"
              variant="caption"
              color="charcoal"
              className="text-center"
            >
              {submitError}
            </Text>
          </View>
        )
      )}

      {/* ---- Navigation footer ---- */}
      <View
        className="flex-row w-full max-w-xl self-center gap-3 px-4 pt-3 border-t border-stone-border bg-surface"
        style={{ paddingBottom: insets.bottom + 12 }}
      >
        {showBackButton && (
          <View className="flex-1">
            <Button variant="secondary" onPress={back} disabled={isSubmitting}>
              Back
            </Button>
          </View>
        )}
        <View className="flex-1">
          <Button
            variant="primary"
            onPress={handleNext}
            loading={isSubmitting}
            disabled={isSubmitting || (isLastStep && !online)}
          >
            {continueLabel}
          </Button>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
