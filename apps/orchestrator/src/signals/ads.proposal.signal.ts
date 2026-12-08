import { defineSignal } from '@temporalio/workflow';

// "Try again" on a proposal on hold: the platforms that refused are tried
// now instead of at the next hour
export const adProposalAgainSignal = defineSignal('adProposalAgain');
