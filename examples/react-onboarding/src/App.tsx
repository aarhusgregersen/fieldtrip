import type { FieldName, StepName } from "@fieldtripjs/core";
import { createFlowContext } from "@fieldtripjs/react";
import type { ReactNode } from "react";
import { onboarding } from "./flow";

const { FlowProvider, useFlowContext } = createFlowContext(onboarding);

function TextField({ name, label, type = "text" }: { name: FieldName<typeof onboarding>; label: string; type?: string }) {
  const { field } = useFlowContext();
  const { value, issues, onChange } = field(name);
  return (
    <label>
      {label}
      <input type={type} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} aria-invalid={issues.length > 0} />
      {issues[0] && <span className="issue">{issues[0]}</span>}
    </label>
  );
}

function UseCaseField() {
  const { field } = useFlowContext();
  const { value, issues, onChange } = field("useCase");
  const options = { ecommerce: "We sell online", agency: "We build for clients", saas: "We run a SaaS" };
  return (
    <fieldset>
      <legend>What do you do?</legend>
      {Object.entries(options).map(([option, label]) => (
        <label key={option} className="choice">
          <input type="radio" name="useCase" checked={value === option} onChange={() => onChange(option)} />
          {label}
        </label>
      ))}
      {issues[0] && <span className="issue">{issues[0]}</span>}
    </fieldset>
  );
}

function Summary() {
  const { values } = useFlowContext();
  return <pre>{JSON.stringify(values, null, 2)}</pre>;
}

const steps: Record<StepName<typeof onboarding>, { title: string; body: ReactNode }> = {
  company: {
    title: "Your company",
    body: (
      <>
        <TextField name="name" label="Company name" />
        <TextField name="employees" label="Employees" type="number" />
      </>
    ),
  },
  useCase: { title: "Your business", body: <UseCaseField /> },
  shopify: { title: "Your store", body: <TextField name="storeUrl" label="Store URL" type="url" /> },
  sales: { title: "Talk to sales", body: <TextField name="phone" label="Phone" type="tel" /> },
  invite: { title: "Invite a teammate", body: <TextField name="email" label="Email (optional)" type="email" /> },
  done: { title: "Check your answers", body: <Summary /> },
};

function Onboarding() {
  const { step, path, forecast, isComplete, isPending, canGoBack, next, back, reset } = useFlowContext();

  if (isComplete) {
    return (
      <section>
        <h1>All set</h1>
        <p>Path taken: {path.join(" → ")}</p>
        <Summary />
        <button type="button" onClick={reset}>Start over</button>
      </section>
    );
  }

  const current = steps[step];
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void next();
      }}
    >
      <p className="progress">
        Step {path.length} of {forecast.length}
      </p>
      <h1>{current.title}</h1>
      {current.body}
      <div className="actions">
        <button type="button" onClick={back} disabled={!canGoBack}>
          Back
        </button>
        <button type="submit" disabled={isPending}>
          {step === "done" ? "Finish" : "Next"}
        </button>
      </div>
    </form>
  );
}

export function App() {
  return (
    <FlowProvider>
      <main>
        <Onboarding />
      </main>
    </FlowProvider>
  );
}
