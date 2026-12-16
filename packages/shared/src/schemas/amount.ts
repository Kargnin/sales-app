import { z } from 'zod';

// Validate and canonicalize decimals without a binary floating-point conversion.
export function positiveAmount(wholeDigits: number) {
  return z
    .string()
    .regex(
      new RegExp(
        '^(0|[1-9][0-9]{0,' + (wholeDigits - 1) + '})(?:[.][0-9]{1,2})?$',
      ),
      `Enter an amount with up to ${wholeDigits} whole digits and two decimal places`,
    )
    .transform((input) => {
      const [whole, fraction = ''] = input.split('.');
      return whole + '.' + fraction.padEnd(2, '0');
    })
    .refine((input) => input !== '0.00', 'Enter a positive amount');
}
