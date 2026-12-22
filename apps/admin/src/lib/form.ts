import type { FieldErrors, FieldValues, Resolver } from "react-hook-form";
import type { z } from "zod";

/**
 * React Hook Form resolver backed by a Zod schema. The schema is the one from
 * @named-local/core, so the form accepts exactly what the API accepts. Forms edit plain strings;
 * the API schemas turn "" into null themselves. `submit` receives the schema's OUTPUT.
 */
export function zodResolver<T extends FieldValues>(schema: z.ZodType): Resolver<T> {
  return async (values) => {
    const r = await schema.safeParseAsync(values);
    if (r.success) return { values: values as T, errors: {} };
    const errors: Record<string, unknown> = {};
    for (const issue of r.error.issues) {
      const key = issue.path.join(".") || "root";
      if (!(key in errors)) errors[key] = { type: issue.code, message: issue.message };
    }
    return { values: {}, errors: errors as FieldErrors<T> };
  };
}
