// The only in-memory shape of an organization's brand, built only by
// BrandHubRepository.loadSnapshot
export interface BrandSnapshot {
  organizationName: string;
  brandVoiceMd: string | null;
  positioningMd: string | null;
}
