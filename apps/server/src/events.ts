import { EventEmitter } from 'node:events';

export interface EventMap {
  'stock.changed': [merchantId: string, productIds: string[]];
  'udhaar.risky': [merchantId: string, customerId: string, billTotal: number];
  'pool.joined': [poolId: string, merchantId: string];
  'pool.closed': [poolId: string];
  'pool.status': [poolId: string, status: string];
  'payment.received': [merchantId: string, customerId: string, amount: number, paymentId: string];
  'bill.confirmed': [merchantId: string, billId: string];
}

export type Events = EventEmitter<EventMap>;
export const events = (): Events => new EventEmitter<EventMap>();
