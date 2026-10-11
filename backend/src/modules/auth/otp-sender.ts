import { logger } from '../../common/utils/logger.js';

export interface OtpMessage {
  phoneE164: string;
  code: string;
}

/** Delivers a one-time code to the customer; throws when the message could not be handed off. */
export interface OtpSender {
  send(message: OtpMessage): Promise<void>;
}

/** Development sender: nothing leaves the server, the fixed code is echoed back by the API instead. */
export class MockOtpSender implements OtpSender {
  async send(): Promise<void> {}
}

export interface WhatsAppCloudSettings {
  accessToken: string;
  phoneNumberId: string;
  templateName: string;
  templateLanguage: string;
  apiVersion: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Sends the code through an approved WhatsApp "Authentication" template on the Meta Cloud API.
 * Such templates take the code as the single body parameter and again on the copy-code button.
 */
export class WhatsAppCloudOtpSender implements OtpSender {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly settings: WhatsAppCloudSettings) {
    this.fetchImpl = settings.fetchImpl ?? fetch;
  }

  async send({ phoneE164, code }: OtpMessage): Promise<void> {
    const { accessToken, phoneNumberId, templateName, templateLanguage, apiVersion } = this.settings;
    const response = await this.fetchImpl(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: phoneE164.replace(/^\+/, ''),
        type: 'template',
        template: {
          name: templateName,
          language: { code: templateLanguage },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: code }] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
          ],
        },
      }),
      signal: AbortSignal.timeout(this.settings.timeoutMs ?? 10_000),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      logger.error('WhatsApp OTP delivery failed', { status: response.status, detail: detail.slice(0, 500) });
      throw new Error(`WhatsApp Cloud API responded with ${response.status}`);
    }
  }
}

export interface OtpSenderConfig {
  OTP_PROVIDER: 'mock' | 'whatsapp_cloud';
  WHATSAPP_CLOUD_ACCESS_TOKEN?: string | undefined;
  WHATSAPP_CLOUD_PHONE_NUMBER_ID?: string | undefined;
  WHATSAPP_CLOUD_OTP_TEMPLATE: string;
  WHATSAPP_CLOUD_TEMPLATE_LANGUAGE: string;
  WHATSAPP_CLOUD_API_VERSION: string;
}

export function createOtpSender(config: OtpSenderConfig): OtpSender {
  if (config.OTP_PROVIDER !== 'whatsapp_cloud') return new MockOtpSender();
  return new WhatsAppCloudOtpSender({
    accessToken: config.WHATSAPP_CLOUD_ACCESS_TOKEN ?? '',
    phoneNumberId: config.WHATSAPP_CLOUD_PHONE_NUMBER_ID ?? '',
    templateName: config.WHATSAPP_CLOUD_OTP_TEMPLATE,
    templateLanguage: config.WHATSAPP_CLOUD_TEMPLATE_LANGUAGE,
    apiVersion: config.WHATSAPP_CLOUD_API_VERSION,
  });
}
