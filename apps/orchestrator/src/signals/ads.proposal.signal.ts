import { defineSignal } from '@temporalio/workflow';

// "Try again" on a proposal on hold: the platforms that refused are tried
// now instead of at the next hour
export const adProposalAgainSignal = defineSignal('adProposalAgain');

// C5-8: the render worker answered for the cut (uploaded or failed): the
// workflow looks now instead of at the next minute
export const adProposalCutSignal = defineSignal('adProposalCut');
