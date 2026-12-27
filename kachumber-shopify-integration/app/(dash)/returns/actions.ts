'use server';
import { redirect } from "next/navigation";
import { hasDashboardSession } from "@/lib/auth";
import { moveRequest, saveSettings, setCharge } from "@/lib/returns-admin";

// Server actions can be called directly, so each one checks the login itself.
async function signedIn() { if (!await hasDashboardSession()) redirect("/login"); }
const s = (f: FormData, k: string) => String(f.get(k) ?? "");
const back = (path: string, problem: string | null, ok: string) => redirect(`${path}?${problem ? "problem" : "ok"}=${encodeURIComponent(problem ?? ok)}`);
const page = (f: FormData) => (/^\d+$/.test(s(f, "id")) ? `/returns/${s(f, "id")}` : "/returns");

export async function moveAction(f: FormData) {
  await signedIn();
  const problem = await moveRequest(s(f, "id"), { status: s(f, "status"), from: s(f, "from"), message: s(f, "message"), internalNote: s(f, "internalNote"), pickupDate: s(f, "pickupDate"),
    pickupDetails: s(f, "pickupDetails"), replacementRef: s(f, "replacementRef"), creditIssued: s(f, "creditIssued"), creditReference: s(f, "creditReference") });
  back(page(f), problem, "Updated. The customer sees this on their tracking page.");
}
export async function chargeAction(f: FormData) {
  await signedIn();
  back(page(f), await setCharge(s(f, "id"), s(f, "chargeStatus"), s(f, "paymentLink")), "Charge updated.");
}
export async function settingsAction(f: FormData) {
  await signedIn();
  back("/returns", await saveSettings(Object.fromEntries(f)), "Settings saved.");
}
