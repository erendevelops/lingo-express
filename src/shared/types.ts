export type DayStatus = 'partial' | 'done' | 'skipped' | 'left-early';
export interface DayRecord { status: DayStatus; secondsLeft?: number; bootTime?: number; endedBySystem?: boolean }
export interface Settings { minutes: number; startWithWindows: boolean; sounds: boolean }
export interface CardState { due: string; data: unknown; lastCorrect: boolean }
export interface LineProgress { cards: Record<string, CardState>; stop: number; step: number; rides: number; placed: boolean }
export interface AppState { version: 1; firstRunDone: boolean; line: string; settings: Settings; skipDays: string[]; days: Record<string, DayRecord>; lines: Record<string, LineProgress> }

export type ItemKind = 'character' | 'word' | 'phrase';
export interface Item { id: string; kind: ItemKind; text: string; reading: string; accept?: string[]; meaning: string; note?: string; confuse?: Record<string, string>; source: string; reviewed: boolean }
export type StepType = 'recognise' | 'meaning' | 'trace' | 'build' | 'read' | 'order';
export interface Step { type: StepType; item: string; ask?: 'reading' | 'text'; tiles?: string[]; answer?: string[]; hint?: string; why?: { tile: string; slot: number; text: string }[]; otherwise?: string }
export interface Stop { id: string; name: string; title: string; summary: string; items: string[]; steps: Step[] }
export interface Unit { id: string; name: string; stops: Stop[] }
export interface PackManifest { id: string; lineName: string; language: string; lang: string; glyph: string; version: string; license: string; plannedRides: number; units: string[]; comingLater: { unit: string; stops: string[] }[]; features: { tracing: boolean }; theme: { colour: string; press: string; paper: string; paper2: string; hatch: string; radius: number; scenery: 'paddies' | 'olives' } }
export interface Pack { manifest: PackManifest; units: Unit[]; items: Record<string, Item>; strokes: Record<string, string[]> }
/** `introduce` lists the items to show and explain before the step is asked. */
export interface RideStep extends Step { key: string; group: string; review: boolean; introduce: string[]; options?: string[] }
