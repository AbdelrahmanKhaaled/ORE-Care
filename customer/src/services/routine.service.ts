import { api, unwrap } from "@/services/api";
import type { CurrentRoutine, GeneratedRoutine, Routine, RoutineAlternative, RoutineCartChoice, RoutineCartResult, RoutineListItem, ScheduleInput, SwapScope } from "@/types/routine";

const path = (id: string, rest = "") => `/routines/${encodeURIComponent(id)}${rest}`;

export const getCurrentRoutine = async () => unwrap<CurrentRoutine>((await api.get("/routines/current")).data);
export const getRoutine = async (id: string) => unwrap<Routine>((await api.get(path(id))).data);
export const getRoutines = async () => unwrap<{ items: RoutineListItem[] }>((await api.get("/routines", { params: { limit: 20 } })).data).items;

/** The same `idempotencyKey` is answered with the routine that was already made. */
export async function generateRoutine(idempotencyKey: string): Promise<GeneratedRoutine> {
  return unwrap<GeneratedRoutine>((await api.post("/routines", {}, { headers: { "Idempotency-Key": idempotencyKey } })).data);
}

export async function getAlternatives(id: string, stepId: string): Promise<RoutineAlternative[]> {
  return unwrap<{ items: RoutineAlternative[] }>((await api.get(path(id, `/steps/${encodeURIComponent(stepId)}/alternatives`))).data).items;
}

export async function replaceStep(id: string, stepId: string, input: { expectedVersion: number; productId: string; applyTo: SwapScope }): Promise<Routine> {
  return unwrap<Routine>((await api.patch(path(id, `/steps/${encodeURIComponent(stepId)}`), input)).data);
}

export async function saveSchedule(id: string, input: ScheduleInput): Promise<Routine> {
  return unwrap<Routine>((await api.put(path(id, "/schedule"), input)).data);
}

export async function activateRoutine(id: string, expectedVersion: number): Promise<Routine> {
  return unwrap<Routine>((await api.post(path(id, "/activate"), { expectedVersion })).data);
}

export async function deleteRoutine(id: string): Promise<void> {
  await api.delete(path(id));
}

/** Asking twice is safe: a product that is already in the cart stays as it is. */
export async function addRoutineToCart(id: string, choice: RoutineCartChoice = {}): Promise<RoutineCartResult> {
  return unwrap<RoutineCartResult>((await api.post(path(id, "/cart"), choice)).data);
}
