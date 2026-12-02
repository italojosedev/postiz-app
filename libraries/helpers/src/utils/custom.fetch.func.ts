export interface Params {
  baseUrl: string;
  beforeRequest?: (url: string, options: RequestInit) => Promise<RequestInit>;
  afterRequest?: (
    url: string,
    options: RequestInit,
    response: Response
  ) => Promise<boolean>;
}
// The Organization this tab loaded with. The showorg cookie is shared by every
// tab, so the backend compares this value with the session's Organization and
// refuses writes from a tab that still shows another one. Switching
// Organization reloads the page, which is the only way to reset it
let loadedOrg: string | undefined;

export const setLoadedOrg = (id?: string | null) => {
  if (loadedOrg || !id) {
    return;
  }
  loadedOrg = id;
};

// For requests that do not go through customFetch, like the Agent chat
export const getLoadedOrg = () => loadedOrg;

// The same refusal as isLoadedOrgMismatch, as the Agent chat gets it: an Error
// with the HTTP status and the parsed body
export const isLoadedOrgMismatchError = (error: unknown) => {
  const { status, payload } = (error || {}) as {
    status?: number;
    payload?: { code?: string };
  };
  return status === 409 && payload?.code === 'loaded_org_mismatch';
};

// The backend refuses a stale tab with 409 and this code; other 409s, like the
// OAuth one, go to their caller
export const isLoadedOrgMismatch = async (response: Response) => {
  if (response.status !== 409) {
    return false;
  }
  const { code } = await response
    .clone()
    .json()
    .catch(() => ({}));
  return code === 'loaded_org_mismatch';
};

export const customFetch = (
  params: Params,
  auth?: string,
  showorg?: string,
  secured: boolean = true
) => {
  return async function newFetch(url: string, options: RequestInit = {}) {
    const loggedAuth =
      typeof window === 'undefined'
        ? undefined
        : new URL(window.location.href).searchParams.get('loggedAuth');
    const newRequestObject = await params?.beforeRequest?.(url, options);
    const authNonSecuredCookie =
      typeof document === 'undefined'
        ? null
        : document.cookie
            .split(';')
            .find((p) => p.includes('auth='))
            ?.split('=')[1];

    const authNonSecuredOrg =
      typeof document === 'undefined'
        ? null
        : document.cookie
            .split(';')
            .find((p) => p.includes('showorg='))
            ?.split('=')[1];

    const authNonSecuredImpersonate =
      typeof document === 'undefined'
        ? null
        : document.cookie
            .split(';')
            .find((p) => p.includes('impersonate='))
            ?.split('=')[1];

    const fetchRequest = await fetch(params.baseUrl + url, {
      ...(secured ? { credentials: 'include' } : {}),
      ...(newRequestObject || options),
      headers: {
        ...(showorg
          ? { showorg }
          : authNonSecuredOrg
          ? { showorg: authNonSecuredOrg }
          : {}),
        ...(loadedOrg ? { 'x-loaded-org': loadedOrg } : {}),
        ...(options.body instanceof FormData
          ? {}
          : { 'Content-Type': 'application/json' }),
        Accept: 'application/json',
        ...(loggedAuth ? { auth: loggedAuth } : {}),
        ...options?.headers,
        ...(auth
          ? { auth }
          : authNonSecuredCookie
          ? { auth: authNonSecuredCookie }
          : {}),
        ...(authNonSecuredImpersonate
          ? { impersonate: authNonSecuredImpersonate }
          : {}),
      },
      // @ts-ignore
      ...(!options.next && options.cache !== 'force-cache'
        ? { cache: options.cache || 'no-store' }
        : {}),
    });

    if (
      !params?.afterRequest ||
      (await params?.afterRequest?.(url, options, fetchRequest))
    ) {
      return fetchRequest;
    }

    // @ts-ignore
    return new Promise((res) => {}) as Response;
  };
};

export const fetchBackend = customFetch({
  get baseUrl() {
    return process.env.BACKEND_URL!;
  },
});
