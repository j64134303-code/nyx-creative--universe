export function enforceStudioIntakeGate(plan) {
  const clarification = String(plan?.clarification || "").trim();
  const required = plan?.mode === "clarification" || Boolean(clarification);
  if (!required) return { required: false, plan: plan && typeof plan === "object" ? plan : null, operations: Array.isArray(plan?.operations) ? plan.operations : [] };
  const safePlan = { ...(plan && typeof plan === "object" ? plan : {}), mode: "clarification", operations: [], clarification: clarification || "NYX needs one creative decision before production can begin." };
  return { required: true, plan: safePlan, operations: [] };
}
