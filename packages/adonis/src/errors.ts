import { Exception } from "@adonisjs/core/exceptions";
import type { FieldIssues } from "@fieldtripjs/core";

export interface ValidationMessage {
  readonly field: string;
  readonly message: string;
  readonly rule: "fieldtrip";
  readonly meta: { readonly step: string };
}

// Shaped like VineJS's ValidationError, so AdonisJS renders it the same way: redirect back with
// flashed errors for forms (@inputError, Inertia's `errors`), 422 with `{ errors }` for JSON.
export class FlowValidationException extends Exception {
  static override status = 422;
  static override code = "E_VALIDATION_ERROR";

  readonly messages: readonly ValidationMessage[];

  constructor(
    readonly step: string,
    readonly issues: FieldIssues,
  ) {
    super("Validation failure");
    this.messages = Object.entries(issues).flatMap(([field, messages]) =>
      messages.map((message) => ({ field, message, rule: "fieldtrip" as const, meta: { step } })),
    );
  }
}

// A form for a step the user isn't on and can't go back to, e.g. a page from an abandoned branch
// reopened with the browser's back button.
export class FlowStepException extends Exception {
  static override status = 409;
  static override code = "E_FLOW_STEP_NOT_ON_PATH";

  constructor(
    readonly step: string,
    readonly path: readonly string[],
  ) {
    super(`Step "${step}" is not on the flow's current path (${path.join(" → ")})`);
  }
}
