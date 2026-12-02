import { HAS_REMOTE_API } from '@/config/brand';
import type { MaterialRequest } from '@/types/domain';
import { apiRequest } from '../api/client';
import { synced } from '../api/session';
import {
  createMaterialRequest as demoCreateMaterialRequest,
  issueMaterialRequest as demoIssueMaterialRequest,
  rejectMaterialRequest as demoRejectMaterialRequest,
  type MaterialRequestCreateInput,
} from '../materialRequestService';

export * from '../materialRequestService';

export function createMaterialRequest(
  input: MaterialRequestCreateInput,
): MaterialRequest | Promise<MaterialRequest> {
  if (!HAS_REMOTE_API) return demoCreateMaterialRequest(input);
  return (async () => {
    const req = await apiRequest<MaterialRequest>('/material-requests/', {
      method: 'POST',
      body: input,
    });
    return synced(`Material request ${req.code}`, req);
  })();
}

export function issueMaterialRequest(
  requestId: string,
  note = '',
): MaterialRequest | Promise<MaterialRequest> {
  if (!HAS_REMOTE_API) return demoIssueMaterialRequest(requestId, note);
  return (async () => {
    const req = await apiRequest<MaterialRequest>(`/material-requests/${requestId}/issue/`, {
      method: 'POST',
      body: { note },
    });
    return synced(`Issued ${req.code}`, req);
  })();
}

export function rejectMaterialRequest(
  requestId: string,
  reason: string,
): MaterialRequest | Promise<MaterialRequest> {
  if (!HAS_REMOTE_API) return demoRejectMaterialRequest(requestId, reason);
  return (async () => {
    const req = await apiRequest<MaterialRequest>(`/material-requests/${requestId}/reject/`, {
      method: 'POST',
      body: { reason },
    });
    return synced(`Rejected ${req.code}`, req);
  })();
}
