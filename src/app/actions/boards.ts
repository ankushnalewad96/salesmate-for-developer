"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { addWidget, createBoard, deleteBoard, isTemplate, moveWidget, removeWidget, renameBoard } from "@/lib/services/boards";

const s = (f: FormData, k: string) => String(f.get(k) ?? "");
/** Keeps the board's filters (?days=…&mp=…) when returning to it. */
const back = (f: FormData, boardId: string) => {
  const qs = s(f, "qs").replace(/^\?/, "");
  return `/boards/${boardId}${/^[\w=&%.,:-]*$/.test(qs) && qs ? `?${qs}` : ""}`;
};

export async function createBoardAction(form: FormData) {
  const { db, workspace } = await requireRole("member");
  const t = s(form, "template");
  const b = await createBoard(db, workspace.id, s(form, "name"), isTemplate(t) ? t : "blank");
  revalidatePath("/boards");
  redirect(`/boards/${b.id}`);
}

export async function addWidgetAction(form: FormData) {
  const { db, workspace } = await requireRole("member");
  const boardId = s(form, "boardId");
  await addWidget(db, workspace.id, boardId, { type: s(form, "type"), metric: s(form, "metric"), source: s(form, "source") });
  redirect(back(form, boardId));
}

export async function widgetAction(form: FormData) {
  const { db, workspace } = await requireRole("member");
  const boardId = s(form, "boardId");
  const widgetId = s(form, "widgetId");
  const op = s(form, "op");
  if (op === "remove") await removeWidget(db, workspace.id, boardId, widgetId);
  else if (op === "up" || op === "down") await moveWidget(db, workspace.id, boardId, widgetId, op === "up" ? -1 : 1);
  redirect(back(form, boardId));
}

export async function renameBoardAction(form: FormData) {
  const { db, workspace } = await requireRole("member");
  const boardId = s(form, "boardId");
  await renameBoard(db, workspace.id, boardId, s(form, "name"));
  redirect(back(form, boardId));
}

export async function deleteBoardAction(form: FormData) {
  const { db, workspace } = await requireRole("member");
  await deleteBoard(db, workspace.id, s(form, "boardId"));
  revalidatePath("/boards");
  redirect("/boards");
}
