// What the phone and the server say to each other. Both sides use this file.
import type { Rec } from './core';

/** The place in this list is the number stored online, so only ever add to the end. */
export const KINDS = ['entries', 'jama', 'kharcha', 'customers', 'staff', 'services', 'stock', 'shop'] as const;
export type Change = [kind: number, rec: Rec & Record<string, unknown>];
/** Most records in one request, going up and coming down. */
export const MAX_PUSH = 200, PAGE = 400;

/** Changes one salon may save in a day, so one faulty phone cannot use up the free limit for everyone. */
export const DAILY = 20000;

export interface Me { salon: number; email: string; started: number; seq: number }
/** `seq` is where to carry on from next time. `more` means ask again straight away. */
export interface SyncReply { seq: number; more: boolean; rows: Change[] }
