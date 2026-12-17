import type { Request, Response, NextFunction } from 'express';
import type { ZodError, ZodTypeAny, output } from 'zod';
import { apiErrorSchema } from '@sales-app/shared';

export class InvalidInput extends Error {
  readonly fields: Record<string, string[]> = Object.create(null);

  constructor(error: ZodError) {
    super('Validation failed');
    for (const issue of error.issues) {
      const path = issue.path.join('.') || '_form';
      (this.fields[path] ??= []).push(issue.message);
    }
  }

  response() {
    return apiErrorSchema.parse({ error: this.message, fields: this.fields });
  }
}

export function parseQuery<S extends ZodTypeAny>(
  schema: S,
  req: Request,
): output<S> {
  const result = schema.safeParse(req.query);
  if (!result.success) throw new InvalidInput(result.error);
  return result.data;
}

export const validate = (schema: ZodTypeAny) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      // Do not log or include raw inputs. Login and invitation data are private.
      res.status(400).json(new InvalidInput(result.error).response());
      return;
    }
    req.body = result.data;
    next();
  };
};
