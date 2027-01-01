import type { ProviderKey, ProviderUsageAccount } from '../../lib/types';

export function mergeProviderUsage(
  existingKeys: ProviderKey[],
  accounts: ProviderUsageAccount[],
  accountName: (id: string) => string,
  createdAt = new Date().toISOString(),
): { keys: ProviderKey[]; usageByKey: Record<string, ProviderUsageAccount> } {
  const existingKeyIds = new Set(existingKeys.map((key) => key.id));
  const syntheticKeys: ProviderKey[] = [];
  const usageByKey: Record<string, ProviderUsageAccount> = {};

  for (let index = 0; index < accounts.length; index += 1) {
    const account = accounts[index];
    const id = account.key_id || `account_${index}`;
    usageByKey[id] = account;
    if (existingKeyIds.has(id)) continue;
    existingKeyIds.add(id);
    syntheticKeys.push({
      id,
      name: account.name || accountName(id),
      credential_type: account.key_id ? 'api_key' : 'oauth',
      enabled: account.status !== 'disabled',
      invalid: account.status === 'reauth_required',
      created_at: createdAt,
    });
  }

  return { keys: [...existingKeys, ...syntheticKeys], usageByKey };
}
