import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * クラス名をまとめる(shadcn/ui・Magic UI の部品が使う決まりの関数)。
 * 条件付きのクラスを clsx で並べ、Tailwind の打ち消し合うクラスは tailwind-merge で後ろを残す。
 * 2026-11-28 に部品の土台(shadcn/ui・Radix UI・Motion・Magic UI)を入れた時に足した。
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
