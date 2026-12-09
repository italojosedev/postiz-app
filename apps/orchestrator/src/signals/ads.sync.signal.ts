import { defineSignal } from '@temporalio/workflow';

// Something changed while the sync ran: it runs once more when it is done
export const adSyncAgainSignal = defineSignal('adSyncAgain');
