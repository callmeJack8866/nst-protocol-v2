"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createTransports = createTransports;
const nodemailer_1 = __importDefault(require("nodemailer"));
function createTransports(config) {
    const smtp = config.emailReady ? nodemailer_1.default.createTransport({ host: config.smtp.host, port: config.smtp.port, secure: config.smtp.secure, requireTLS: !config.smtp.secure, auth: { user: config.smtp.user, pass: config.smtp.password }, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000, logger: false, debug: false }) : null;
    const telegram = async (method, body) => {
        if (!config.tgReady)
            throw Error('TG_NOT_CONFIGURED');
        const response = await fetch(`https://api.telegram.org/bot${config.tg.token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(method === 'getUpdates' ? 35000 : 10000) });
        const text = await response.text();
        if (text.length > 1024 * 1024)
            throw Error('TG_RESPONSE_TOO_LARGE');
        return JSON.parse(text);
    };
    return { telegram, async send(kind, destination, text, link, options) {
            if (kind === 'email') {
                if (!smtp)
                    return { state: 'failed', code: 'SMTP_NOT_CONFIGURED', permanent: true };
                try {
                    const result = await smtp.sendMail({ from: config.smtp.from, to: destination, subject: options?.subject || 'NST 交易提醒', text: text + (link ? `\n打开订单处理：${link}` : '') });
                    return result.accepted?.some((x) => String(typeof x === 'string' ? x : x.address).toLowerCase() === destination.toLowerCase()) ? { state: 'sent', providerId: result.messageId } : { state: 'failed', code: 'SMTP_RECIPIENT_REJECTED', permanent: true, invalidChannel: true };
                }
                catch (error) {
                    if (['ETIMEDOUT', 'ECONNRESET', 'ESOCKET', 'ECONNECTION'].includes(error.code))
                        return { state: 'unknown', code: 'SMTP_ACK_UNKNOWN' };
                    const code = Number(error.responseCode || 0);
                    return { state: 'failed', code: code ? `SMTP_${code}` : 'SMTP_TRANSPORT_FAILED', permanent: code >= 500, invalidChannel: [550, 553].includes(code) && error.rejected?.includes(destination) };
                }
            }
            if (!config.tgReady)
                return { state: 'failed', code: 'TG_NOT_CONFIGURED', permanent: true };
            try {
                const result = await telegram('sendMessage', { chat_id: destination, text, ...(link ? { reply_markup: { inline_keyboard: [[{ text: '打开订单处理', url: link }]] } } : {}) });
                if (result.ok && Number.isSafeInteger(result.result?.message_id))
                    return { state: 'sent', providerId: String(result.result.message_id) };
                const code = Number(result.error_code || 0);
                return { state: 'failed', code: `TG_${code || 'REJECTED'}`, permanent: [400, 403, 401].includes(code), invalidChannel: code === 403, retryAfter: Number(result.parameters?.retry_after || 0) };
            }
            catch {
                return { state: 'unknown', code: 'TG_ACK_UNKNOWN' };
            }
        } };
}
