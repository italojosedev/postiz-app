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
  AdAudience,
  AdCampaignView,
  AdCheck,
  AdObjective,
  AdPlatform,
  useAdActions,
  useAdCampaign,
  useAdLimits,
  useAdOrganizations,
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
  AdFormAsset,
  AdFormCopy,
  MAX_ASSETS,
  VariantsCard,
} from '@gitroom/frontend/components/ads/form/variants.card';
import { StrategyCard } from '@gitroom/frontend/components/ads/form/strategy.card';
import { AudienceModal } from '@gitroom/frontend/components/ads/form/audience.modal';
import { AdsMediaPicker } from '@gitroom/frontend/components/ads/form/ads.media.picker';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { RunningEdit } from '@gitroom/frontend/components/ads/running/running.edit';
import { AdNotFound } from '@gitroom/frontend/components/ads/detail/ads.detail';
import { MobileAdsForm } from '@gitroom/frontend/components/ads/form/mobile.ads.form';

const isHttps = (url: string) => /^https:\/\/\S+$/i.test(url.trim());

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
    (campaign?.copies || []).map(({ id, name, text, author, authorName }) => ({
      id,
      name,
      text,
      author,
      authorName,
    }))
  );
  const [assets, setAssets] = useState<AdFormAsset[]>(
    (campaign?.assets || []).map(
      ({ id, mediaId, name, path, thumbnail, kind }) => ({
        id,
        mediaId,
        name,
        path,
        thumbnail,
        kind,
      })
    )
  );
  const [landingChecked, setLandingChecked] = useState<{
    url: string;
    ok: boolean;
    status: number | null;
  } | null>(null);
  const [serverChecks, setServerChecks] = useState<AdCheck[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [copyTextErrors, setCopyTextErrors] = useState<number[]>([]);

  const organizationId = orgId || organizations?.[0]?.id || '';
  const organization = organizations?.find(({ id }) => id === organizationId);
  const currency = organization?.adsCurrency || campaign?.currency || 'USD';
  const { data: limits } = useAdLimits(organizationId ? [organizationId] : []);

  const cents = budget.trim() === '' ? 0 : parseAdMoney(budget, currency);
  const dailyBudgetCents = cents ?? 0;
  const variants = variantCount(copies.length, assets.length);
  const userName = user?.name || '';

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
      copies: filled.map(({ copy: { id, name, text }, index }) => ({
        id,
        name:
          name.trim() ||
          t('ads_copy_default_name', 'Copy {{n}}', { n: index + 1 }),
        text,
      })),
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
    setCopies(
      result.data.copies.map(({ id, name, text, author, authorName }) => ({
        id,
        name,
        text,
        author,
        authorName,
      }))
    );
    setAssets(
      result.data.assets.map(
        ({ id, mediaId, name, path, thumbnail, kind }) => ({
          id,
          mediaId,
          name,
          path,
          thumbnail,
          kind,
        })
      )
    );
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
        <span className="flex items-center gap-[6px] text-[12px] text-textItemBlur">
          {t('ads_made_by', 'Made by')}
          {madeBy}
        </span>
      </div>
    </div>
  );

  const actionButtons = (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={saveDraft}
        className="h-[44px] rounded-[8px] bg-btnSimple px-[20px] text-[14px] font-medium text-newTextColor disabled:opacity-50"
      >
        {t('ads_save_draft', 'Save draft')}
      </button>
      <button
        type="button"
        disabled={busy}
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
        onCopies={(list) => {
          setCopyTextErrors([]);
          setCopies(
            list.map((copy) =>
              copy.author === 'HUMAN' && !copy.authorName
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
      dailyBudgetCents={dailyBudgetCents}
      variants={variants}
      platforms={platforms}
      madeBy={madeBy}
      copies={copies}
      checks={checks}
      failed={!!failedChecks.length}
      tracking={trackingLink(landingUrl, trackingKey, platforms[0], savedId)}
    />
  );

  if (mobile) {
    return (
      <MobileAdsForm
        header={header}
        banner={banner}
        strategy={strategy}
        variants={variantsCard}
        aside={aside}
        actions={actionButtons}
      />
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-[16px] p-[20px] text-newTextColor">
      <div className="flex items-start justify-between gap-[16px]">
        {header}
        <div className="flex gap-[8px]">{actionButtons}</div>
      </div>
      {banner}
      <div className="grid items-start gap-[16px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-[16px]">
          {strategy}
          {variantsCard}
        </div>
        {aside}
      </div>
    </div>
  );
};

// /ads/[id]/edit: the form for a draft or a campaign waiting for approval, the
// running-edit screen for an APPROVED or PAUSED one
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
  if (campaign.status === 'DRAFT' || campaign.status === 'AWAITING_APPROVAL') {
    return <AdsForm campaign={campaign} />;
  }
  if (campaign.status === 'APPROVED' || campaign.status === 'PAUSED') {
    return <RunningEdit campaign={campaign} />;
  }
  return <div />;
};
