// What the phone and the server say to each other. Both sides use this file.
import type { Rec } from './core';

/** The place in this list is the number stored online, so only ever add to the end. */
export const KINDS = ['entries', 'jama', 'kharcha', 'customers', 'staff', 'services', 'stock', 'shop', 'closes'] as const;
export type Change = [kind: number, rec: Rec & Record<string, unknown>];
/** Most records in one request, going up and coming down. */
export const MAX_PUSH = 200, PAGE = 400;

/** Changes one salon may save in a day, so one faulty phone cannot use up the free limit for everyone. */
export const DAILY = 20000;

export interface Me { salon: number; email: string; started: number; seq: number }
/** One phone the owner has connected. `staff` is empty for the counter phone. */
export interface PhoneInfo { id: string; staff: string; seen: number }
export interface Invite { id: string; code: string }
/** How long a QR for a staff phone works. */
export const INVITE_MS = 30 * 60000, MAX_PHONES = 20;

/** What a staff phone sends for one entry. The server looks up names and rates itself, so a phone cannot make them up. */
export interface Work { id: string; ts: number; items: { sid: string; n: number }[]; total: number; pay: 'cash' | 'upi' | 'udhaar'; staff?: string; cust?: string; cname?: string; cphone?: string; ask?: 1 }
/** Most entries from a staff phone in one request, and in one day. */
export const MAX_WORK = 50, DAILY_WORK = 500;

/** `seq` is where to carry on from next time. `more` means ask again straight away. */
export interface SyncReply { seq: number; more: boolean; rows: Change[] }
