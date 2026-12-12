import { afterEach, describe, expect, it, vi } from 'vitest';

import { redactLogText } from '@/common/utils/logger.js';
import { REDACTED, sanitizeAuditValue } from '@/modules/audit/audit.sanitize.js';

describe('sensitive values never reach logs or the audit trail', () => {
  afterEach(() => vi.restoreAllMocks());

  it('masks payout destinations, tokens and secrets echoed by driver errors', () => {
    const text = 'Invalid `prisma.refund.update()` invocation: data: { payoutDestination: "SA0380000000608010167519", payoutMask: "•••• 7519" } '
      + 'Authorization: Bearer abc.def-123 x-api-key=live-key-999 password: hunter2';
    const out = redactLogText(text);
    expect(out).not.toMatch(/SA0380000000608010167519|abc\.def-123|live-key-999|hunter2/);
    expect(out).toContain('payoutMask'); // masked display value is not secret
  });

  it('logger.error prints an Error through the redactor', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { logger } = await import('@/common/utils/logger.js');
    logger.error('failed', new Error('unique violation payoutDestination="SA03800000006080101675"'));
    expect(JSON.stringify(spy.mock.calls)).not.toContain('SA03800000006080101675');
  });

  it('audit values drop a payout destination / IBAN but keep ordinary destination ids', () => {
    expect(sanitizeAuditValue({ payoutDestination: 'SA03', destination: 'SA04', iban: 'SA05', destinationCityId: 8455, payoutReference: 'BANK-1' }))
      .toEqual({ payoutDestination: REDACTED, destination: REDACTED, iban: REDACTED, destinationCityId: 8455, payoutReference: 'BANK-1' });
  });
});
