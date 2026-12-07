'use client';

import { FC, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
import { useToaster } from '@gitroom/react/toaster/toaster';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import {
  AdActionResult,
  AdAudience,
  AdCampaignView,
  AdCheck,
  AdDraftLineKey,
  AdObjective,
  AdPlatform,
  useAdActions,
  useAdCampaign,
  useAdLeadSources,
  useAdLimits,
  useAdOrganizations,
  useAdSalesSources,
  useIsMobile,
} from '@gitroom/frontend/components/ads/ads.hooks';
import {
  parseAdMoney,
  toBudgetText,
  variantCount,
} from '@gitroom/frontend/components/ads/ads.format';
import { MadeBy } from '@gitroom/frontend/components/ads/made.by';
import {
  checkFieldMessage,
  draftChecks,
  FormAside,
  GOOGLE_DESCRIPTION_MAX,
  trackingLink,
} from '@gitroom/frontend/components/ads/form/form.aside';
import {
  AdCopyWrite,
  AdFormAsset,
  AdFormCopy,
  MAX_ASSETS,
  VariantsCard,
} from '@gitroom/frontend/components/ads/form/variants.card';
import { SpendLimit } from '@gitroom/frontend/components/ads/spend.limit';
import { StrategyCard } from '@gitroom/frontend/components/ads/form/strategy.card';
import { AudienceModal } from '@gitroom/frontend/components/ads/form/audience.modal';
import { AdsMediaPicker } from '@gitroom/frontend/components/ads/form/ads.media.picker';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { RunningEdit } from '@gitroom/frontend/components/ads/running/running.edit';
import { AdNotFound } from '@gitroom/frontend/components/ads/detail/ads.detail';
import { MobileAdsForm } from '@gitroom/frontend/components/ads/form/mobile.ads.form';
import { CampaignMadeBy } from '@gitroom/frontend/components/ads/list/ads.table';
import {
  AdFormMode,
  BriefCard,
  DraftModeSegment,
  DraftSourceChips,
} from '@gitroom/frontend/components/ads/form/ai/brief.card';
import {
  DraftLines,
  draftLineStates,
} from '@gitroom/frontend/components/ads/form/ai/draft.lines';
import { DraftFailureBanner } from '@gitroom/frontend/components/ads/form/ai/draft.failure';
import {
  AD_DRAFT_LINES,
  AdDraftFormValues,
  draftFormValues,
  formChanged,
} from '@gitroom/frontend/components/ads/form/ai/draft.line.value';

const isHttps = (url: string) => /^https:\/\/\S+$/i.test(url.trim());

const toFormCopy = ({
  id,
  name,
  text,
  author,
  authorName,
}: AdCampaignView['copies'][number]): AdFormCopy => ({
  id,
  name,
  text,
  author,
  authorName,
});

const toFormAsset = ({
  id,
  mediaId,
  name,
  path,
  thumbnail,
  kind,
}: AdFormAsset): AdFormAsset => ({ id, mediaId, name, path, thumbnail, kind });

// Names the blocking checks that failed: "Campaign name, daily budget and assets"
const useFailedList = (checks: AdCheck[], hasAssets: boolean) => {
  const t = useT();
  const names: Partial<Record<AdCheck['key'], string>> = {
    name: t('ads_failed_name', 'campaign name'),
    objective: t('ads_failed_objective', 'objective'),
    platforms: t('ads_failed_platforms', 'platforms'),
    budget: t('ads_failed_budget', 'daily budget'),
    landing: t('ads_failed_landing', 'landing page'),
    variants: hasAssets
      ? t('ads_failed_copies', 'copies')
      : t('ads_failed_assets', 'assets'),
    sales_source: t('ads_failed_sales_source', 'sales source'),
    lead_source: t('ads_failed_lead_source', 'lead source'),
  };
  const list = checks
    .filter(({ ok, blocking }) => !ok && blocking)
    .map(({ key }) => names[key] || key)
    .join(', ');
  return list.charAt(0).toUpperCase() + list.slice(1);
};

export const AdsForm: FC<{ campaign?: AdCampaignView }> = ({ campaign }) => {
  const t = useT();
  const router = useRouter();
  const toaster = useToaster();
  const modals = useModals();
  const user = useUser();
  const mobile = useIsMobile();
  const { mutate } = useSWRConfig();
  const actions = useAdActions();
  const { data: organizations } = useAdOrganizations();

  const [savedId, setSavedId] = useState(campaign?.id || null);
  const [trackingKey, setTrackingKey] = useState(campaign?.trackingKey || null);
  const [orgId, setOrgId] = useState(campaign?.organization.id || '');
  const [name, setName] = useState(campaign?.name || '');
  const [objective, setObjective] = useState<AdObjective | null>(
    campaign?.objective || null
  );
  const [budget, setBudget] = useState(
    campaign?.dailyBudgetCents
      ? toBudgetText(campaign.dailyBudgetCents, campaign.currency)
      : ''
  );
  const [budgetInvalid, setBudgetInvalid] = useState(false);
  const [landingUrl, setLandingUrl] = useState(campaign?.landingUrl || '');
  const [platforms, setPlatforms] = useState<AdPlatform[]>(
    campaign?.platforms || []
  );
  const [audience, setAudience] = useState<AdAudience>(
    campaign?.audience || { ageMin: null, ageMax: null, interests: [] }
  );
  const [copies, setCopies] = useState<AdFormCopy[]>(
    (campaign?.copies || []).map(toFormCopy)
  );
  const [assets, setAssets] = useState<AdFormAsset[]>(
    (campaign?.assets || []).map(toFormAsset)
  );
  const [landingChecked, setLandingChecked] = useState<{
    url: string;
    ok: boolean;
    status: number | null;
  } | null>(null);
  const [serverChecks, setServerChecks] = useState<AdCheck[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [copyTextErrors, setCopyTextErrors] = useState<number[]>([]);
  // Ruling B-10: the agent drafts new campaigns and the ones it created
  const [mode, setMode] = useState<AdFormMode>(
    campaign?.createdByAi ? 'ai' : 'manual'
  );
  const [brief, setBrief] = useState(campaign?.brief || '');
  const [focusKey, setFocusKey] = useState<AdDraftLineKey | null>(null);
  const [writing, setWriting] = useState<AdCopyWrite | null>(null);

  const organizationId = orgId || organizations?.[0]?.id || '';
  const organization = organizations?.find(({ id }) => id === organizationId);
  const currency = organization?.adsCurrency || campaign?.currency || 'USD';
  const { data: limits } = useAdLimits(organizationId ? [organizationId] : []);
  const { data: salesSources } = useAdSalesSources();
  const { data: leadSources } = useAdLeadSources();
  const ofOrganization = ({ organization }: { organization: { id: string } }) =>
    organization.id === organizationId;

  const cents = budget.trim() === '' ? 0 : parseAdMoney(budget, currency);
  const dailyBudgetCents = cents ?? 0;
  const variants = variantCount(copies.length, assets.length);
  const userName = user?.name || '';
  const draft = campaign?.draft || null;
  const drafting = campaign?.status === 'DRAFTING';
  const aiAllowed = campaign ? campaign.createdByAi : !savedId;

  // The page is only fetched once typing stops
  useEffect(() => {
    if (!isHttps(landingUrl) || !organizationId) {
      return;
    }
    let live = true;
    const timer = setTimeout(async () => {
      const result = await actions.checkLanding(
        organizationId,
        landingUrl.trim()
      );
      if (live && result.ok) {
        setLandingChecked({ url: landingUrl, ...result.data });
      }
    }, 600);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [landingUrl, organizationId]);

  // Ruling B-9: a line of the draft opens its field in "Write it yourself"
  useEffect(() => {
    if (mode !== 'manual' || !focusKey) {
      return;
    }
    const field = document.getElementById(`ads-field-${focusKey}`);
    field?.scrollIntoView?.({ block: 'center' });
    field?.focus();
    setFocusKey(null);
  }, [mode, focusKey]);

  const landing =
    landingChecked?.url === landingUrl
      ? landingChecked
      : { ok: isHttps(landingUrl), status: null as number | null };

  const liveChecks = draftChecks({
    name,
    objective,
    platforms,
    currency,
    dailyBudgetCents,
    landing,
    copies,
    assets,
    // Known for the organization the campaign was saved in
    connectedPlatforms:
      campaign?.organization.id === organizationId
        ? campaign.connectedPlatforms
        : [],
    sources: {
      org: organization?.name || '',
      sales: !!salesSources?.some(ofOrganization),
      lead: !!leadSources?.some(ofOrganization),
    },
  });
  const checks = serverChecks || liveChecks;
  const failedChecks = (serverChecks || []).filter(
    ({ ok, blocking }) => !ok && blocking
  );
  const failedList = useFailedList(failedChecks, assets.length > 0);

  const fieldError = (key: AdCheck['key'], hasAssets = true) => {
    const check = failedChecks.find((c) => c.key === key);
    return check ? checkFieldMessage(t, check, hasAssets) : undefined;
  };

  const changeOrganization = async (id: string) => {
    if (id === organizationId) {
      return;
    }
    if (
      assets.length &&
      !(await deleteDialog(
        t(
          'ads_org_change',
          'The picked assets belong to the current organization. Changing it removes them from this campaign.'
        ),
        t('ads_org_change_yes', 'Yes, change it'),
        t('ads_org_change_title', 'Change the organization?'),
        t('ads_org_change_no', 'No, keep it')
      ))
    ) {
      return;
    }
    setAssets([]);
    setOrgId(id);
  };

  const editAudience = () =>
    modals.openModal({
      title: t('ads_edit_audience', 'Edit audience'),
      withCloseButton: true,
      children: (close) => (
        <AudienceModal value={audience} onSave={setAudience} close={close} />
      ),
    });

  const pickAssets = () =>
    modals.openModal({
      title: t('ads_add_from_media', 'Add from Media'),
      withCloseButton: true,
      children: (close) => (
        <AdsMediaPicker
          orgId={organizationId}
          picked={assets.map(({ mediaId }) => mediaId)}
          room={MAX_ASSETS - assets.length}
          onAdd={(added) => setAssets((current) => [...current, ...added])}
          close={close}
        />
      ),
    });

  const refresh = () =>
    mutate((key) => typeof key === 'string' && key.startsWith('ads-'));

  // A draft is saved whatever is missing; the id comes back so a second save
  // updates it
  const save = async () => {
    setServerChecks(null);
    setCopyTextErrors([]);
    if (cents === null) {
      setBudgetInvalid(true);
      return null;
    }
    setBudgetInvalid(false);

    // An unfinished copy is not sent: a blank one is dropped, a nameless one gets
    // a default name, one without text stops the save
    const filled = copies
      .map((copy, index) => ({ copy, index }))
      .filter(({ copy }) => copy.name.trim() || copy.text.trim());
    const missingText = filled
      .filter(({ copy }) => !copy.text.trim())
      .map(({ index }) => index);
    setCopyTextErrors(missingText);
    if (missingText.length) {
      toaster.show(
        t('ads_copy_text_required', 'Write the text or remove this copy.'),
        'warning'
      );
      return null;
    }
    const body = {
      organizationId,
      name,
      objective,
      landingUrl,
      platforms,
      audience,
      dailyBudgetCents: cents,
      copies: filled.map(
        ({ copy: { id, name, text, author, originalAiText }, index }) => ({
          id,
          name:
            name.trim() ||
            t('ads_copy_default_name', 'Copy {{n}}', { n: index + 1 }),
          text,
          // Still the text the agent wrote (Ruling B-7)
          ...(author === 'AI' && originalAiText === text
            ? { author, originalAiText }
            : {}),
        })
      ),
      assets: assets.map(({ id, mediaId }) => ({ id, mediaId })),
    };
    const result = savedId
      ? await actions.update(savedId, body)
      : await actions.create(body);
    if (!result.ok) {
      toaster.show(
        'status' in result && result.status === 409
          ? t('ads_changed', 'The campaign changed, open it again.')
          : t('ads_save_failed', 'Could not save the campaign.'),
        'warning'
      );
      return null;
    }
    // Take back what the server kept, with the ids, so the next save updates the
    // same rows instead of re-creating them
    setCopies(result.data.copies.map(toFormCopy));
    setAssets(result.data.assets.map(toFormAsset));
    if (!savedId) {
      // The address of the saved draft, without remounting the form so a failed
      // send keeps its banner
      window.history.replaceState(null, '', `/ads/${result.data.id}/edit`);
    }
    setSavedId(result.data.id);
    setTrackingKey(result.data.trackingKey);
    refresh();
    return result.data.id;
  };

  const failed = () =>
    toaster.show(
      t('ads_save_failed', 'Could not save the campaign.'),
      'warning'
    );

  const saveDraft = async () => {
    setBusy(true);
    try {
      const id = await save();
      if (id) {
        toaster.show(t('ads_draft_saved', 'Draft saved'), 'success');
      }
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  };

  const sendForApproval = async () => {
    setBusy(true);
    try {
      const id = await save();
      const sent = id ? await actions.send(id) : null;
      if (!sent) {
        return;
      }
      if (!sent.ok) {
        toaster.show(
          'status' in sent && sent.status === 409
            ? t('ads_changed', 'The campaign changed, open it again.')
            : t('ads_send_failed', 'Could not send the campaign for approval.'),
          'warning'
        );
        return;
      }
      if ('checks' in sent.data) {
        setServerChecks(sent.data.checks);
        return;
      }
      refresh();
      toaster.show(t('ads_sent', 'Sent for approval'), 'success');
      router.push(`/ads/${id}`);
    } catch {
      failed();
    } finally {
      setBusy(false);
    }
  };

  // The agent's actions: a 409 means the campaign moved on, so it is read again
  const runDraft = async (
    call: () => Promise<AdActionResult<AdCampaignView>>
  ) => {
    setBusy(true);
    try {
      const result = await call();
      if (!result.ok) {
        const conflict = 'status' in result && result.status === 409;
        toaster.show(
          conflict
            ? t('ads_changed', 'The campaign changed, open it again.')
            : t(
                'ads_draft_action_failed',
                'Could not reach the agent. Try again.'
              ),
          'warning'
        );
        if (conflict) {
          refresh();
        }
        return null;
      }
      refresh();
      return result.data;
    } catch {
      toaster.show(
        t('ads_draft_action_failed', 'Could not reach the agent. Try again.'),
        'warning'
      );
      return null;
    } finally {
      setBusy(false);
    }
  };

  const startDraft = async () => {
    const started = await runDraft(() =>
      actions.draft({ organizationId, brief: brief.trim() })
    );
    if (started) {
      router.replace(`/ads/${started.id}/edit`);
    }
  };

  // "Rewrite with AI" and "Write another" (#5): the agent writes one copy from
  // what the form holds now; it is kept by "Save draft"
  const writeCopy = async ({ index, another }: AdCopyWrite) => {
    const target = copies[index];
    const rewrite = another ? '' : target.text.trim();
    setWriting({ index, another });
    try {
      const result = await actions.writeCopy({
        organizationId,
        name:
          (!another && target.name.trim()) ||
          t('ads_copy_default_name', 'Copy {{n}}', {
            n: another ? copies.length + 1 : index + 1,
          }),
        ...(rewrite ? { rewrite } : {}),
        context: {
          name: name.trim() || undefined,
          objective: objective || undefined,
          landingUrl: landingUrl.trim() || undefined,
          interests: audience.interests.map(({ label }) => label),
          otherCopies: copies
            .filter((copy, i) => (another || i !== index) && copy.text.trim())
            .map(({ text }) => text),
        },
      });
      if (!result.ok) {
        toaster.show(
          'status' in result && result.status === 504
            ? t('ads_copy_write_timeout', 'The agent took too long. Try again.')
            : t(
                'ads_draft_action_failed',
                'Could not reach the agent. Try again.'
              ),
          'warning'
        );
        return;
      }
      const written: Omit<AdFormCopy, 'name'> = {
        text: result.data.text,
        author: 'AI',
        authorName: null,
        originalAiText: result.data.originalAiText,
      };
      // The other copies may have been edited meanwhile
      setCopies((current) =>
        another
          ? [...current, { name: result.data.name, ...written }]
          : current.map((copy, i) =>
              i === index ? { ...copy, ...written } : copy
            )
      );
    } catch {
      toaster.show(
        t('ads_draft_action_failed', 'Could not reach the agent. Try again.'),
        'warning'
      );
    } finally {
      setWriting(null);
    }
  };

  const editLine = (key: AdDraftLineKey) => {
    setMode('manual');
    setFocusKey(key);
  };

  // Restore is a local change, kept by "Save draft" (Ruling B-9)
  const restoreLine = (key: AdDraftLineKey, original: unknown) => {
    switch (key) {
      case 'name':
        return setName(String(original));
      case 'objective':
        return setObjective(original as AdObjective);
      case 'dailyBudget':
        setBudgetInvalid(false);
        return setBudget(toBudgetText(Number(original), currency));
      case 'landingUrl':
        return setLandingUrl(String(original));
      case 'audience':
        return setAudience(original as AdAudience);
      case 'platforms':
        return setPlatforms(original as AdPlatform[]);
      case 'assets': {
        const known = [...assets, ...(campaign?.assets || [])];
        return setAssets(
          (original as string[]).flatMap((mediaId) => {
            const asset = known.find((a) => a.mediaId === mediaId);
            return asset ? [toFormAsset(asset)] : [];
          })
        );
      }
      default: {
        const copyId = draft?.lines.find((line) => line.key === key)?.copyId;
        const removed = campaign?.copies.find(({ id }) => id === copyId);
        return setCopies((current) =>
          current.some(({ id }) => id === copyId)
            ? current.map((copy) =>
                copy.id === copyId ? { ...copy, text: String(original) } : copy
              )
            : removed
            ? [...current, { ...toFormCopy(removed), text: String(original) }]
            : current
        );
      }
    }
  };

  const madeBy = (
    <MadeBy
      by={campaign?.createdByAi ? 'ai' : 'human'}
      name={
        campaign?.createdByAi
          ? t('ads_ai_agent', 'AI agent')
          : campaign?.createdBy?.name || userName
      }
    />
  );

  const header = (
    <div className="flex flex-col gap-[4px]">
      <button
        type="button"
        onClick={() => router.push('/ads')}
        className="self-start text-[13px] text-textItemBlur"
      >
        {t('ads_back', '‹ Campaigns')}
      </button>
      <div className="flex items-center gap-[10px]">
        <h1 className="text-[22px] font-medium">
          {name || t('ads_new_campaign', 'New campaign')}
        </h1>
        {campaign?.createdByAi ? (
          // #20 shows the pills under the brief
          !(mobile && mode === 'ai') && (
            <CampaignMadeBy campaign={campaign} pills />
          )
        ) : (
          <span className="flex items-center gap-[6px] text-[12px] text-textItemBlur">
            {t('ads_made_by', 'Made by')}
            {madeBy}
          </span>
        )}
      </div>
    </div>
  );

  // Nothing to save while the agent writes, or before it has a campaign; #25
  // cannot be sent until the missing lines are written
  const failure = !drafting ? draft?.failure : null;
  const locked = busy || drafting || !!writing || (mode === 'ai' && !campaign);
  const actionButtons = (
    <>
      <button
        type="button"
        disabled={locked}
        onClick={saveDraft}
        className="h-[44px] rounded-[8px] bg-btnSimple px-[20px] text-[14px] font-medium text-newTextColor disabled:opacity-50"
      >
        {t('ads_save_draft', 'Save draft')}
      </button>
      <button
        type="button"
        disabled={locked || (mode === 'ai' && !!failure)}
        onClick={sendForApproval}
        className="h-[44px] rounded-[8px] bg-btnPrimary px-[20px] text-[14px] font-medium text-white disabled:opacity-50"
      >
        {t('ads_send', 'Send for approval')}
      </button>
    </>
  );

  const banner = !!failedChecks.length && (
    <div
      role="alert"
      className="rounded-[12px] border border-[#f97066] bg-[#f97066]/10 px-[16px] py-[12px] text-[14px]"
    >
      <b className="block">
        {failedChecks.length === 1
          ? t(
              'ads_banner_one',
              '1 thing to fix before this can be sent for approval'
            )
          : t(
              'ads_banner_many',
              '{{n}} things to fix before this can be sent for approval',
              { n: failedChecks.length }
            )}
      </b>
      <span className="text-textItemBlur">
        {t('ads_banner_saved', '{{list}}. Your draft was saved as it is.', {
          list: failedList,
        })}
      </span>
    </div>
  );

  const strategy = (
    <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
      <StrategyCard
        organizations={organizations || []}
        organizationId={organizationId}
        name={name}
        objective={objective}
        budget={budget}
        landingUrl={landingUrl}
        platforms={platforms}
        audience={audience}
        errors={{
          name: fieldError('name'),
          objective: fieldError('objective'),
          platforms: fieldError('platforms'),
          budget: budgetInvalid
            ? t('ads_field_budget_format', 'Enter an amount, like 25.00.')
            : fieldError('budget'),
          landing: fieldError('landing'),
        }}
        onOrganization={changeOrganization}
        onName={setName}
        onObjective={setObjective}
        onBudget={setBudget}
        onLanding={setLandingUrl}
        onPlatforms={setPlatforms}
        onEditAudience={editAudience}
      />
    </fieldset>
  );

  const failedVariants = failedChecks.some(({ key }) => key === 'variants');
  const variantsCard = (
    <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
      <VariantsCard
        copies={copies}
        assets={assets}
        counter={t(
          'ads_variants_counter',
          '{{copies}} copies × {{assets}} assets = {{variants}} variants',
          { copies: copies.length, assets: assets.length, variants }
        )}
        failed={failedVariants}
        copiesError={copies.length ? undefined : fieldError('variants', true)}
        assetsError={assets.length ? undefined : fieldError('variants', false)}
        googleMax={
          platforms.includes('GOOGLE_ADS') ? GOOGLE_DESCRIPTION_MAX : undefined
        }
        copyTextErrors={copyTextErrors}
        copyFieldIds={Object.fromEntries(
          (draft?.lines || []).flatMap(({ key, copyId }) =>
            copyId ? [[copyId, `ads-field-${key}`]] : []
          )
        )}
        ai={{ writing, onWrite: writeCopy }}
        onCopies={(list) => {
          setCopyTextErrors([]);
          setCopies(
            list.map((copy) =>
              // A copy the agent wrote is the person's once they change it
              copy.originalAiText !== undefined &&
              copy.text !== copy.originalAiText
                ? {
                    ...copy,
                    author: 'HUMAN',
                    authorName: userName,
                    originalAiText: undefined,
                  }
                : copy.author === 'HUMAN' && !copy.authorName
                ? { ...copy, authorName: userName }
                : copy
            )
          );
        }}
        onAssets={setAssets}
        onPickAssets={pickAssets}
      />
    </fieldset>
  );

  const aside = (
    <FormAside
      currency={currency}
      limit={limits?.[0]}
      dailyBudgetCents={
        drafting && campaign ? campaign.dailyBudgetCents : dailyBudgetCents
      }
      variants={variants}
      platforms={platforms}
      madeBy={madeBy}
      copies={copies}
      checks={checks}
      failed={!!failedChecks.length}
      tracking={trackingLink(landingUrl, trackingKey, platforms[0], savedId)}
      draft={
        draft
          ? {
              drafting,
              lines: AD_DRAFT_LINES.length,
              editors: (campaign?.editedBy || []).map((editor) => ({
                ...editor,
                lines: draft.lines.filter(
                  (line) =>
                    line.author === 'HUMAN' && line.editedById === editor.id
                ).length,
              })),
            }
          : undefined
      }
    />
  );

  const segment = aiAllowed && (
    <DraftModeSegment
      mode={mode}
      locked={drafting || !!writing}
      note={
        mobile
          ? undefined
          : mode !== 'ai'
          ? t(
              'ads_mode_note_manual',
              'You write the strategy and the variants. The agent can still write a single copy for you; it stays marked as AI.'
            )
          : failure
          ? undefined
          : drafting
          ? t(
              'ads_mode_note_writing',
              'The agent is writing. You can read the lines as they arrive; editing opens when it finishes.'
            )
          : t(
              'ads_mode_note_ai',
              'Describe the campaign. The agent drafts every line from your brief and the Brand Hub, and you can change any of them.'
            )
      }
      onMode={setMode}
    />
  );

  const formValues: AdDraftFormValues = {
    name,
    objective,
    dailyBudgetCents: cents,
    landingUrl,
    audience,
    platforms,
    copies,
    assets,
  };
  // Draft again and Try again rewrite only the lines still written by the
  // agent, so what the person changed here is saved first
  const saveThenDraft = async (
    call: () => Promise<AdActionResult<AdCampaignView>>
  ) => {
    if (campaign && formChanged(formValues, campaign)) {
      setBusy(true);
      let saved: string | null = null;
      try {
        saved = await save();
        if (!saved && cents === null) {
          toaster.show(
            t('ads_field_budget_format', 'Enter an amount, like 25.00.'),
            'warning'
          );
        }
      } catch {
        failed();
      } finally {
        setBusy(false);
      }
      if (!saved) {
        return;
      }
    }
    await runDraft(call);
  };

  const draftLines = campaign && draft && (
    <DraftLines
      campaign={campaign}
      values={drafting ? draftFormValues(campaign) : formValues}
      userId={user?.id || ''}
      busy={busy}
      onEdit={editLine}
      onRestore={restoreLine}
      onStop={() => runDraft(() => actions.stopDraft(campaign.id))}
      compact={mobile}
    />
  );

  const aiButtonClass =
    'h-[44px] rounded-[8px] bg-ai px-[20px] text-[14px] font-semibold text-white disabled:opacity-50';
  const briefCard = (
    <BriefCard
      organizations={organizations || []}
      organizationId={organizationId}
      onOrganization={campaign ? undefined : changeOrganization}
      brief={brief}
      readOnly={drafting}
      onBrief={setBrief}
      chips={
        draft && (
          <DraftSourceChips
            sources={draft.sources}
            mediaNext={
              !!campaign &&
              drafting &&
              draftLineStates(campaign).some(
                ({ key, state }) => key === 'assets' && state !== 'done'
              )
            }
          />
        )
      }
      action={
        !campaign ? (
          <button
            type="button"
            disabled={busy || !brief.trim() || !organizationId}
            onClick={startDraft}
            className={aiButtonClass}
          >
            {t('ads_draft_start', 'Write the draft')}
          </button>
        ) : (
          campaign.status === 'DRAFT' && (
            <button
              type="button"
              disabled={busy || !brief.trim()}
              onClick={() =>
                saveThenDraft(() =>
                  actions.draftAgain(campaign.id, brief.trim())
                )
              }
              className={aiButtonClass}
            >
              {t('ads_draft_again', 'Draft again')}
            </button>
          )
        )
      }
    />
  );

  const failureBanner = campaign && failure && (
    <DraftFailureBanner
      failure={failure}
      org={campaign.organization.name}
      written={draft?.lines.length || 0}
      busy={busy}
      onContinue={() => setMode('manual')}
      onRetry={() => saveThenDraft(() => actions.retryDraft(campaign.id))}
    />
  );
  const failureFooter = (
    <p className="text-[12px] text-textItemBlur">
      {t('ads_draft_failed_footer', 'Nothing was sent or spent.')}
    </p>
  );

  // #20: the same cards stacked, the aside reduced to the spending limit
  if (mobile) {
    const pills = campaign?.createdByAi && (
      <CampaignMadeBy campaign={campaign} pills />
    );
    return (
      <MobileAdsForm
        header={header}
        segment={segment}
        banner={banner}
        actions={actionButtons}
      >
        {mode === 'manual' ? (
          <>
            {strategy}
            {variantsCard}
            {aside}
          </>
        ) : failureBanner ? (
          <>
            {failureBanner}
            {pills}
            {draftLines}
            {failureFooter}
          </>
        ) : (
          <>
            {briefCard}
            {pills}
            {draftLines}
            {campaign &&
              (drafting ? (
                aside
              ) : (
                <>
                  {limits?.[0] && (
                    <SpendLimit
                      limit={limits[0]}
                      addDailyCents={dailyBudgetCents}
                    />
                  )}
                  <p className="text-[12px] leading-[1.5] text-textItemBlur">
                    {t(
                      'ads_mobile_draft_note',
                      '{{copies}} copies × {{assets}} assets = {{variants}} variants. Nothing is spent until the campaign is approved.',
                      { copies: copies.length, assets: assets.length, variants }
                    )}
                  </p>
                </>
              ))}
          </>
        )}
      </MobileAdsForm>
    );
  }

  const top = (
    <div className="flex items-start justify-between gap-[16px]">
      {header}
      <div className="flex gap-[8px]">{actionButtons}</div>
    </div>
  );

  // #25: the agent stopped; the lines written so far, and what can be done
  if (mode === 'ai' && failureBanner) {
    return (
      <div className="flex flex-1 flex-col gap-[16px] p-[20px] text-newTextColor">
        {top}
        {segment}
        {failureBanner}
        {banner}
        {draftLines}
        {failureFooter}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-[16px] p-[20px] text-newTextColor">
      {top}
      {segment}
      {banner}
      <div className="grid items-start gap-[16px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-[16px]">
          {mode === 'ai' ? (
            <>
              {briefCard}
              {draftLines}
            </>
          ) : (
            <>
              {strategy}
              {variantsCard}
            </>
          )}
        </div>
        {(mode === 'manual' || campaign) && aside}
      </div>
    </div>
  );
};

// /ads/[id]/edit: the form for a draft (also while the agent writes it) or a
// campaign waiting for approval, the running-edit screen for an APPROVED,
// ACTIVE, PAUSED or OFF_LIMIT one
export const AdsEditRoute: FC = () => {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { data: campaign, error } = useAdCampaign(id);

  useEffect(() => {
    if (campaign?.status === 'ENDED') {
      router.replace(`/ads/${id}`);
    }
  }, [campaign?.status]);

  if (error || (campaign && !campaign.id)) {
    return <AdNotFound />;
  }
  if (!campaign) {
    return <LoadingComponent />;
  }
  if (
    campaign.status === 'DRAFTING' ||
    campaign.status === 'DRAFT' ||
    campaign.status === 'AWAITING_APPROVAL'
  ) {
    // A new key when the agent finishes, so the form takes the lines it wrote
    return (
      <AdsForm
        key={`${id}:${campaign.status === 'DRAFTING' ? 'drafting' : 'ready'}`}
        campaign={campaign}
      />
    );
  }
  if (
    campaign.status === 'APPROVED' ||
    campaign.status === 'ACTIVE' ||
    campaign.status === 'PAUSED' ||
    campaign.status === 'OFF_LIMIT'
  ) {
    return <RunningEdit campaign={campaign} />;
  }
  return <div />;
};
