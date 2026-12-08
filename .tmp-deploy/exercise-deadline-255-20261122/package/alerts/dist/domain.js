"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifiedExerciseDeadline = exports.isBuyerExerciseNotice = void 0;
exports.exerciseFeedDeadline = exerciseFeedDeadline;
exports.sellerInitialMarginRequirement = sellerInitialMarginRequirement;
exports.marginAction = marginAction;
exports.currentNotificationPayload = currentNotificationPayload;
exports.cancelledNotificationPayload = cancelledNotificationPayload;
exports.reminderTime = reminderTime;
exports.deriveIntents = deriveIntents;
exports.taskStillValid = taskStillValid;
exports.renderMessage = renderMessage;
const ethers_1 = require("ethers");
const amount = (raw, decimals) => raw === undefined ? '待核验' : `${(0, ethers_1.formatUnits)(raw, decimals)} USDT`;
const validWallet = (s) => /^0x[0-9a-f]{40}$/i.test(s) && !/^0x0{40}$/i.test(s);
const sellerMarginActive = (s) => s.marginDeadline > 0 && s.marginSide !== 2 && s.status === 4;
const buyerExerciseTitle = '买方行权申请已提交';
const positiveInt = (n) => Number.isSafeInteger(n) && Number(n) > 0;
const isBuyerExerciseNotice = (kind, p) => kind === 'exercise' && (p.deadlineType === 'seller_exercise_feed' || p.title === buyerExerciseTitle);
exports.isBuyerExerciseNotice = isBuyerExerciseNotice;
const verifiedExerciseDeadline = (p) => p.deadlineType === 'seller_exercise_feed' && positiveInt(p.exerciseRequestAt) && positiveInt(p.deadline) && p.deadline > p.exerciseRequestAt ? p.deadline : null;
exports.verifiedExerciseDeadline = verifiedExerciseDeadline;
function exerciseFeedDeadline(requestAt, windowSeconds) {
    const deadline = requestAt + windowSeconds;
    return positiveInt(requestAt) && positiveInt(windowSeconds) && positiveInt(deadline) ? deadline : null;
}
function sellerInitialMarginRequirement(order) {
    const notional = BigInt(order.notionalUSDT), initial = BigInt(order.initialMargin), current = BigInt(order.currentMargin);
    let strike = BigInt(order.strikePrice), price = BigInt(order.lastFeedPrice), pnl = 0n;
    if (strike > 0n && price > 0n && notional > 0n) {
        if (order.dividendAdjustment && BigInt(order.dividendAmount || 0) > 0n) {
            const dividend = BigInt(order.dividendAmount);
            strike = dividend < strike ? strike - dividend : 0n;
        }
        if (strike > 0n) {
            const difference = BigInt(order.direction) === 0n ? strike - price : price - strike;
            pnl = difference >= 0n ? difference * notional / strike : -((-difference) * notional / strike);
        }
    }
    const net = current + pnl, restore = initial > net ? initial - net : 0n, minimum = (notional * BigInt(order.sellerAdditionalMarginRate || 0) + 9999n) / 10000n;
    return [restore, minimum, 1n].reduce((a, b) => a > b ? a : b).toString();
}
function marginAction(s, recipientIsSeller) {
    const seconds = s.marginWindowSeconds || 0;
    const window = seconds > 0 && seconds % 3600 === 0 ? `${seconds / 3600}小时` : seconds > 0 && seconds % 60 === 0 ? `${seconds / 60}分钟` : '';
    const request = recipientIsSeller ? '请' : '卖方需';
    return `${request}${window ? `自本次追保触发起${window}内` : '在链上截止时间前'}补足保证金，否则将触发平仓。以以下链上截止时间为准，不从收到提醒时重新计时。本次最低补足（恢复初始风险保证金率）${amount(s.requiredMargin, s.decimals)}，订单单次最低追加 ${s.minimumMargin === '0' ? '大于 0 USDT' : amount(s.minimumMargin, s.decimals)}，不设剩余差额例外。补款不重置期限，解除以链上动态喂价确认结果为准。${recipientIsSeller ? '' : '买方当前无需补款，请关注卖方处理结果。'}`;
}
// Recheck before dispatch: a delayed price notification must neither omit an
// active margin call nor keep an old top-up demand after that call is resolved.
function currentNotificationPayload(kind, payload, s, wallet) {
    if (kind === 'result' && payload.status === 10 && s.status === 10)
        return cancelledNotificationPayload(payload, s);
    if ((0, exports.isBuyerExerciseNotice)(kind, payload))
        return { ...payload, deadlineType: 'seller_exercise_feed', deadline: (0, exports.verifiedExerciseDeadline)(payload) };
    if (kind !== 'feed' && kind !== 'margin')
        return payload;
    const isSeller = wallet.toLowerCase() === s.seller.toLowerCase();
    if (sellerMarginActive(s))
        return { ...payload, action: marginAction(s, isSeller), responsible: '卖方', deadline: s.marginDeadline };
    if (kind === 'feed')
        return { ...payload, action: isSeller ? '查看最新价格及订单风险状态' : '查看最新价格和是否需要处理', responsible: '买卖双方', deadline: null };
    return payload;
}
function cancelledNotificationPayload(payload, s) {
    const reason = s?.cancellationReason;
    return { ...payload, action: '无需操作，可查看退款记录', responsible: '无需操作', deadline: null,
        ...(reason ? { reason: `#${payload.orderId} 因${reason === 'initial_confirmation_timeout' ? '卖方未在期限内确认初始价格' : '初始喂价未在期限内回传'}，订单已取消。` } : {}) };
}
function reminderTime(start, deadline) { return deadline - Math.min(600, Math.floor((deadline - start) / 2)); }
function deriveIntents(previous, s, web, eventCycle, initial = false) {
    const rows = [];
    const add = (kind, wallet, cycle, actionable, title, action, responsible, deadline = null, extra = {}) => { if (!validWallet(wallet))
        return; rows.push({ kind, wallet: wallet.toLowerCase(), cycle, actionable, startedAt: extra.exerciseRequestAt || s.startedAt, deadline, payload: { orderId: s.orderId, asset: `${s.name} (${s.code})`, title, action, responsible, deadline, link: `${web.replace(/\/$/, '')}/nst/orders?chainId=${s.chainId}&orderId=${s.orderId}&task=${kind}`, status: s.status, ...extra } }); };
    const price = `${(0, ethers_1.formatUnits)(s.price, 18)} ${s.quoteCurrency}`;
    if (!initial)
        for (const quote of s.cancelledQuotes || []) {
            if (previous?.cancelledQuotes?.some(q => q.quoteId === quote.quoteId))
                continue;
            add('quote_result', quote.wallet, `quote:${quote.quoteId}`, false, `报价 #${quote.quoteId} 已取消`, '查看本次报价实际退款与服务费记录', '报价卖方', null, { funds: s.outcomes || '实际资金情况待核验' });
        }
    if (s.status === 2 && BigInt(s.strike) > 0n) {
        add('initial_confirm', s.seller, s.initialCycle, true, '初始喂价已回传，等待确认', `${s.initialDeadline ? '请于订单显示的截止时间前确认或拒绝' : '请确认或拒绝初始价格（链上未设置确认期限）'}，确认前合约尚未生效。`, '卖方', s.initialDeadline || null, { price: `${(0, ethers_1.formatUnits)(s.strike, 18)} ${s.quoteCurrency}`, subject: `【NST 待办】#${s.orderId} ${s.name}（${s.code}）：请确认初始价格` });
        add('initial_wait', s.buyer, s.initialCycle, false, '初始喂价已回传', '等待已选卖方确认或拒绝；当前无需提交交易', '卖方', null, { price: `${(0, ethers_1.formatUnits)(s.strike, 18)} ${s.quoteCurrency}` });
    }
    const marginActive = sellerMarginActive(s);
    if (marginActive)
        add('margin', s.seller, String(s.marginDeadline), true, '保证金不足，追保中', marginAction(s, true), '卖方', s.marginDeadline, { price, expectedDeadline: s.marginDeadline });
    if (s.status === 5) {
        if (s.exerciseRequested) {
            if (!s.exerciseFeedStarted && positiveInt(s.exerciseRequestAt) && positiveInt(s.exerciseDeadline) && s.exerciseDeadline > s.exerciseRequestAt)
                add('exercise', s.seller, `buyer-exercise:${s.exerciseRequestAt}`, true, buyerExerciseTitle, '请在本次行权喂价期限内查看订单并发起行权喂价；已发起时无需重复操作。', '卖方', s.exerciseDeadline, { deadlineType: 'seller_exercise_feed', exerciseRequestAt: s.exerciseRequestAt });
        }
        else {
            add('exercise', s.seller, previous?.status === 5 ? previous.initialCycle + ':final' : s.initialCycle + ':final', true, '订单等待终期喂价', '查看行权及终期喂价状态；已存在喂价任务时不要重复发起，需授权时按订单提示处理', '卖方', s.finalDeadline || null);
        }
    }
    const changedFeed = s.feedVerified === true;
    if (changedFeed && !initial) {
        if (!marginActive)
            add('feed', s.seller, s.feedCycle, false, s.status === 5 || s.status === 6 ? '行权喂价已更新至 NST' : '动态喂价已更新至 NST', '查看最新价格及订单风险状态', '买卖双方', null, { price, feedCycle: s.feedCycle });
        add('feed', s.buyer, s.feedCycle, false, s.status === 5 || s.status === 6 ? '行权喂价已更新至 NST' : '动态喂价已更新至 NST', marginActive ? marginAction(s, false) : '查看最新价格和是否需要处理', marginActive ? '卖方' : '买卖双方', marginActive ? s.marginDeadline : null, { price, feedCycle: s.feedCycle });
    }
    if (previous && previous.marginDeadline > 0 && !s.marginDeadline && s.status === 4 && !initial) {
        for (const wallet of [s.buyer, s.seller])
            add('margin_resolved', wallet, eventCycle, false, '追保已解除', '保证金风险已由链上状态确认恢复；查看订单', '买卖双方', null, { price });
    }
    if (!initial && previous?.status !== s.status && [4, 8, 9, 10].includes(s.status)) {
        const title = { 4: '合约已生效', 8: '订单已结算', 9: '订单已强平', 10: '订单已取消' }[s.status];
        const timeout = s.status === 10 && s.cancellationReason;
        const cancellation = s.status === 10 ? cancelledNotificationPayload({ orderId: s.orderId }, s) : null;
        const action = cancellation?.action || '查看实际处理结果及资金记录';
        for (const wallet of [s.buyer, s.seller])
            add('result', wallet, eventCycle, false, title, action, cancellation ? '无需操作' : '买卖双方', null, { funds: s.outcomes || '实际资金情况待核验', ...(cancellation?.reason ? { reason: cancellation.reason } : {}), ...(timeout ? { subject: `【NST 通知】#${s.orderId} ${s.name}（${s.code}）：订单已取消` } : {}) });
    }
    return rows;
}
function taskStillValid(kind, payload, s, cycle) {
    if (kind === 'test')
        return true;
    if (kind === 'initial_confirm' || kind === 'initial_wait')
        return s.status === 2 && s.initialCycle === cycle;
    if (kind === 'margin')
        return s.status === 4 && s.marginSide !== 2 && s.marginDeadline === payload.expectedDeadline;
    if (kind === 'exercise')
        return s.status === 5 && ((0, exports.isBuyerExerciseNotice)(kind, payload)
            ? !s.exerciseFeedStarted && (0, exports.verifiedExerciseDeadline)(payload) !== null && payload.exerciseRequestAt === s.exerciseRequestAt && payload.deadline === s.exerciseDeadline
            : !s.exerciseRequested);
    if (kind === 'quote_result')
        return (s.cancelledQuotes || []).some(q => `quote:${q.quoteId}` === cycle);
    if (kind === 'feed')
        return s.feedCycle === payload.feedCycle && ![8, 9, 10].includes(s.status);
    return s.status === payload.status;
}
function renderMessage(payload, phase) {
    const p = payload.status === 10 ? cancelledNotificationPayload(payload) : payload;
    const exerciseDeadline = (0, exports.verifiedExerciseDeadline)(p);
    const deadline = p.status === 10 ? '' : (0, exports.isBuyerExerciseNotice)('exercise', p)
        ? `\n卖方发起行权喂价截止时间：${exerciseDeadline ? new Date(exerciseDeadline * 1000).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + '（北京时间）' : '待核验'}`
        : `\n截止时间：${p.deadline ? new Date(p.deadline * 1000).toISOString() + '（UTC）' : '链上未设置该步骤截止时间'}`;
    return `${p.subject || `订单 #${p.orderId} · ${p.asset}`}\n${phase === 'urgent' ? '紧急提醒（首次与临期合并）：' : phase === 'reminder' ? '临近截止提醒：' : ''}${p.title}${p.price ? `\n标的价格：${p.price}` : ''}${p.reason ? `\n取消原因：${p.reason}` : ''}\n需要谁处理：${p.responsible}\n${p.action}${deadline}${p.funds ? `\n资金情况：${p.funds}` : ''}\n通知仅作提醒，确认、签名及转账请在 NST 和钱包内完成。发送不代表已读。`;
}
