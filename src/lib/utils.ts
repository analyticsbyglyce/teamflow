import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const initials = (name: string) =>
  name.replace(/\(.*\)/, "").trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

export const shortName = (name: string) => name.replace(/\s*\(.*\)/, "");

export const isOverdue = (t: { status: string; due_at: string }) =>
  t.status !== "completed" && new Date(t.due_at).getTime() < Date.now();

export const isDueSoon = (t: { status: string; due_at: string }, minutes = 60) => {
  const ms = new Date(t.due_at).getTime() - Date.now();
  return t.status !== "completed" && ms >= 0 && ms <= minutes * 60_000;
};
