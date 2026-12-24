import {createTransport} from 'nodemailer';
import type {Logger} from '../log';

/** Sends one email. Throws when it could not be handed over. */
export type EmailSender = (message: {to: string; subject: string; text: string}) => Promise<void>;

/** Sends one text message. Throws when it could not be handed over. */
export type SmsSender = (message: {to: string; body: string}) => Promise<void>;

/** Email through an SMTP server, such as "smtps://user:password@smtp.example.org". */
export function createSmtpSender({url, from}: {url: string; from: string}): EmailSender {
  const transport = createTransport(url);
  return async ({to, subject, text}) => {
    await transport.sendMail({from, to, subject, text});
  };
}

export interface TwilioSettings {
  accountSid: string;
  authToken: string;
  /** A sending number in E.164, or a Messaging Service SID ("MG..."). */
  from: string;
  /** Test hook. */
  fetch?: typeof fetch;
}

/** Text messages through Twilio's Messages API. */
export function createTwilioSender({accountSid, authToken, from, fetch: fetchImpl = fetch}: TwilioSettings): SmsSender {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
  const authorization = `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`;
  return async ({to, body}) => {
    const form = new URLSearchParams({To: to, Body: body});
    form.set(from.startsWith('MG') ? 'MessagingServiceSid' : 'From', from);
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {authorization, 'content-type': 'application/x-www-form-urlencoded'},
      body: form,
      signal: AbortSignal.timeout(10_000)
    });
    if(!response.ok) {
      // Twilio's error code says why, such as 21211 for an invalid number. The body holds no secrets.
      const detail = await response.json().catch(() => ({})) as {code?: number; message?: string};
      throw new Error(`Twilio answered ${response.status}${detail.code ? ` (${detail.code})` : ''}`);
    }
  };
}

/**
 * Development only: writes messages to the server log instead of sending
 * them, so codes can be read there.
 */
export function createLogSenders(logger: Logger): {email: EmailSender; sms: SmsSender} {
  return {
    email: async ({to, subject, text}) => {
      logger.info({to, subject, text}, 'email not sent (development): read the code here');
    },
    sms: async ({to, body}) => {
      logger.info({to, body}, 'text message not sent (development): read the code here');
    }
  };
}
