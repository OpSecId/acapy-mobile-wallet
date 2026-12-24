import type {Logger} from '../log';
import {createLogSenders, createSmtpSender, createTwilioSender, type EmailSender, type SmsSender} from './senders';

export type EmailConfig = {transport: 'smtp'; url: string; from: string} | {transport: 'log'} | null;
export type SmsConfig =
  {provider: 'twilio'; accountSid: string; authToken: string; from: string} | {provider: 'log'} | null;

const isLocal = (origin: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);

function need(env: Record<string, string | undefined>, name: string, because: string): string {
  const value = env[name];
  if(!value) {
    throw new Error(`${name} is not set; it is needed ${because}.`);
  }
  return value;
}

/**
 * How verification codes are sent, from MOBILE_WALLET_EMAIL_TRANSPORT
 * (smtp or log) and MOBILE_WALLET_SMS_PROVIDER (twilio or log). Unset turns
 * that kind off. The log transports write codes to the server log, so they
 * are refused unless the web app's origin is this machine.
 */
export function accountVerificationConfig(env: Record<string, string | undefined>, origin: string):
  {email: EmailConfig; sms: SmsConfig} {
  const emailTransport = env.MOBILE_WALLET_EMAIL_TRANSPORT || undefined;
  const smsProvider = env.MOBILE_WALLET_SMS_PROVIDER || undefined;
  for(const [name, value] of [['MOBILE_WALLET_EMAIL_TRANSPORT', emailTransport], ['MOBILE_WALLET_SMS_PROVIDER', smsProvider]]) {
    if(value === 'log' && !isLocal(origin)) {
      throw new Error(`${name}=log writes verification codes to the log: it is for development only, ` +
        'with MOBILE_WALLET_ORIGIN on localhost.');
    }
  }

  let email: EmailConfig = null;
  if(emailTransport === 'smtp') {
    const because = 'with MOBILE_WALLET_EMAIL_TRANSPORT=smtp';
    email = {
      transport: 'smtp',
      url: need(env, 'MOBILE_WALLET_SMTP_URL', because),
      from: need(env, 'MOBILE_WALLET_EMAIL_FROM', because)
    };
  } else if(emailTransport === 'log') {
    email = {transport: 'log'};
  } else if(emailTransport) {
    throw new Error(`MOBILE_WALLET_EMAIL_TRANSPORT must be smtp or log; it is "${emailTransport}".`);
  }

  let sms: SmsConfig = null;
  if(smsProvider === 'twilio') {
    const because = 'with MOBILE_WALLET_SMS_PROVIDER=twilio';
    sms = {
      provider: 'twilio',
      accountSid: need(env, 'MOBILE_WALLET_TWILIO_ACCOUNT_SID', because),
      authToken: need(env, 'MOBILE_WALLET_TWILIO_AUTH_TOKEN', because),
      from: need(env, 'MOBILE_WALLET_TWILIO_FROM', because)
    };
  } else if(smsProvider === 'log') {
    sms = {provider: 'log'};
  } else if(smsProvider) {
    throw new Error(`MOBILE_WALLET_SMS_PROVIDER must be twilio or log; it is "${smsProvider}".`);
  }
  return {email, sms};
}

/** The senders for a configuration. */
export function createAccountVerificationSenders({email, sms}: {email: EmailConfig; sms: SmsConfig}, logger: Logger):
  {email?: EmailSender; sms?: SmsSender} {
  const log = createLogSenders(logger);
  return {
    email: email?.transport === 'smtp' ? createSmtpSender(email) : email?.transport === 'log' ? log.email : undefined,
    sms: sms?.provider === 'twilio' ? createTwilioSender(sms) : sms?.provider === 'log' ? log.sms : undefined
  };
}
