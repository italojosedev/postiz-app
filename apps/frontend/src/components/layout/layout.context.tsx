'use client';

import { ReactNode, useCallback } from 'react';
import { FetchWrapperComponent } from '@gitroom/helpers/utils/custom.fetch';
import { isLoadedOrgMismatch } from '@gitroom/helpers/utils/custom.fetch.func';
import { deleteDialog } from '@gitroom/react/helpers/delete.dialog';
import { useDecisionModal } from '@gitroom/frontend/components/layout/new-modal';
import { useReturnUrl } from '@gitroom/frontend/app/(app)/auth/return.url.component';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';
export default function LayoutContext(params: { children: ReactNode }) {
  if (params?.children) {
    // eslint-disable-next-line react/no-children-prop
    return <LayoutContextInner children={params.children} />;
  }
  return <></>;
}
export function setCookie(cname: string, cvalue: string, exdays: number) {
  if (typeof document === 'undefined') {
    return;
  }
  const d = new Date();
  d.setTime(d.getTime() + exdays * 24 * 60 * 60 * 1000);
  const expires = 'expires=' + d.toUTCString();
  document.cookie = cname + '=' + cvalue + ';' + expires + ';path=/';
}
// One dialog per page, whichever request (or the Agent chat) was refused
let loadedOrgModalOpen = false;

// Another tab switched the Organization, only a reload can continue
export const useLoadedOrgChanged = () => {
  const decision = useDecisionModal();
  const t = useT();

  return useCallback(async () => {
    if (loadedOrgModalOpen) {
      return;
    }
    loadedOrgModalOpen = true;
    try {
      const reload = await decision.open({
        title: t('loaded_org_changed_title', 'Organization changed'),
        onlyApprove: true,
        approveLabel: t('reload', 'Reload'),
        description: t(
          'loaded_org_changed',
          'Your active organization changed. Reload to continue.'
        ),
      });
      // closing the modal keeps the page, so unsaved text can be copied
      if (reload) {
        window.location.reload();
      }
    } finally {
      loadedOrgModalOpen = false;
    }
  }, [decision, t]);
};

function LayoutContextInner(params: { children: ReactNode }) {
  const returnUrl = useReturnUrl();
  const { backendUrl, isGeneral, isSecured } = useVariables();
  const decision = useDecisionModal();
  const loadedOrgChanged = useLoadedOrgChanged();
  const afterRequest = useCallback(
    async (url: string, options: RequestInit, response: Response) => {
      if (
        typeof window !== 'undefined' &&
        (window.location.href.includes('/p/') ||
          window.location.pathname.startsWith('/provider/'))
      ) {
        return true;
      }
      const headerAuth =
        response?.headers?.get('auth') || response?.headers?.get('Auth');
      const showOrg =
        response?.headers?.get('showorg') || response?.headers?.get('Showorg');
      const impersonate =
        response?.headers?.get('impersonate') ||
        response?.headers?.get('Impersonate');
      const logout =
        response?.headers?.get('logout') || response?.headers?.get('Logout');
      if (headerAuth) {
        setCookie('auth', headerAuth, 365);
      }
      if (showOrg) {
        setCookie('showorg', showOrg, 365);
      }
      if (impersonate) {
        setCookie('impersonate', impersonate, 365);
      }
      if (logout && !isSecured) {
        setCookie('auth', '', -10);
        setCookie('showorg', '', -10);
        setCookie('impersonate', '', -10);
        window.location.href = '/';
        return true;
      }
      const reloadOrOnboarding =
        response?.headers?.get('reload') ||
        response?.headers?.get('onboarding');
      if (reloadOrOnboarding) {
        const getAndClear = returnUrl.getAndClear();
        if (getAndClear) {
          window.location.href = getAndClear;
          return true;
        }
      }
      if (response?.headers?.get('onboarding')) {
        window.location.href = isGeneral
          ? '/launches?onboarding=true'
          : '/analytics?onboarding=true';
        return true;
      }

      if (response?.headers?.get('reload')) {
        // a stale org or impersonation was refused, the backend can't clear
        // cookies set here
        if (response.status === 403 && !isSecured) {
          setCookie('showorg', '', -10);
          setCookie('impersonate', '', -10);
        }
        window.location.reload();
        return true;
      }

      if (response.status === 401 || response?.headers?.get('logout')) {
        if (!isSecured) {
          setCookie('auth', '', -10);
          setCookie('showorg', '', -10);
          setCookie('impersonate', '', -10);
        }
        window.location.href = '/';
      }
      if (response.status === 406) {
        if (
          await deleteDialog(
            "This feature is not available during the trial. You can end the trial now: your plan's first payment is charged today instead of at the end of the trial. Only an admin or the super admin of the organization can end the trial and pay.",
            'End trial and pay now',
            'Trial',

          )
        ) {
          window.open('/billing?finishTrial=true', '_blank');
          return false;
        }
        return false;
      }

      // another tab switched the Organization, only a reload can continue
      if (await isLoadedOrgMismatch(response)) {
        await loadedOrgChanged();
        return false;
      }

      if (response.status === 402) {
        const { message, canManageBillingUi } = await response
          .clone()
          .json()
          .catch(() => ({}));
        if (canManageBillingUi === false) {
          await decision.open({
            title: 'Payment Required',
            onlyApprove: true,
            approveLabel: 'OK',
            description: `${message} Please ask an admin of your organization.`,
          });
          return true;
        }
        if (await deleteDialog(message, 'Move to billing', 'Payment Required')) {
          window.open('/billing', '_blank');
          return false;
        }
        return true;
      }
      return true;
    },
    []
  );
  return (
    <FetchWrapperComponent baseUrl={backendUrl} afterRequest={afterRequest}>
      {params?.children || <></>}
    </FetchWrapperComponent>
  );
}
