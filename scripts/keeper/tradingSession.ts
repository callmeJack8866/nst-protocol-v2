export type TradingSessionOrder = {
    market?: string;
    country?: string;
    underlyingName?: string;
    underlyingCode?: string;
};

export type TradingSessionResult = {
    isOpen: boolean;
    reason: string;
    sessionName: string;
};

type SessionWindow = {
    start: number;
    end: number;
};

type SessionRule = {
    name: string;
    timezone: string;
    windows: SessionWindow[];
    match: (text: string) => boolean;
};

function normalize(value?: string): string {
    return String(value || '').trim().toLowerCase();
}

function minutes(hour: number, minute: number): number {
    return hour * 60 + minute;
}

function getZonedParts(date: Date, timezone: string): { weekday: string; minuteOfDay: number } {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).formatToParts(date);

    const get = (type: string) => parts.find((part) => part.type === type)?.value || '';
    const hour = Number(get('hour'));
    const minute = Number(get('minute'));
    return {
        weekday: get('weekday'),
        minuteOfDay: minutes(hour === 24 ? 0 : hour, minute),
    };
}

function isWeekday(weekday: string): boolean {
    return weekday !== 'Sat' && weekday !== 'Sun';
}

function inWindows(minuteOfDay: number, windows: SessionWindow[]): boolean {
    return windows.some((window) => minuteOfDay >= window.start && minuteOfDay <= window.end);
}

const stockRules: SessionRule[] = [
    {
        name: 'US equities',
        timezone: 'America/New_York',
        windows: [{ start: minutes(9, 30), end: minutes(16, 0) }],
        match: (text) => /nasdaq|nyse|nyse arca|cboe|美国|美股/.test(text),
    },
    {
        name: 'Hong Kong equities',
        timezone: 'Asia/Hong_Kong',
        windows: [
            { start: minutes(9, 30), end: minutes(12, 0) },
            { start: minutes(13, 0), end: minutes(16, 0) },
        ],
        match: (text) => /hkex|香港|港股/.test(text),
    },
    {
        name: 'China A-share',
        timezone: 'Asia/Shanghai',
        windows: [
            { start: minutes(9, 30), end: minutes(11, 30) },
            { start: minutes(13, 0), end: minutes(15, 0) },
        ],
        match: (text) => /上交所|深交所|北交所|a股|中国大陆/.test(text),
    },
    {
        name: 'Japan equities',
        timezone: 'Asia/Tokyo',
        windows: [
            { start: minutes(9, 0), end: minutes(11, 30) },
            { start: minutes(12, 30), end: minutes(15, 30) },
        ],
        match: (text) => /tokyo|tse|日本|日股/.test(text),
    },
    {
        name: 'Korea equities',
        timezone: 'Asia/Seoul',
        windows: [{ start: minutes(9, 0), end: minutes(15, 30) }],
        match: (text) => /korea exchange|韩国|韩股/.test(text),
    },
    {
        name: 'Singapore equities',
        timezone: 'Asia/Singapore',
        windows: [
            { start: minutes(9, 0), end: minutes(12, 0) },
            { start: minutes(13, 0), end: minutes(17, 0) },
        ],
        match: (text) => /sgx|新加坡/.test(text),
    },
    {
        name: 'London equities',
        timezone: 'Europe/London',
        windows: [{ start: minutes(8, 0), end: minutes(16, 30) }],
        match: (text) => /london stock exchange|lse|英国|英股/.test(text),
    },
    {
        name: 'Europe equities',
        timezone: 'Europe/Berlin',
        windows: [{ start: minutes(9, 0), end: minutes(17, 30) }],
        match: (text) => /xetra|deutsche borse|euronext|frankfurt|德国|法国|欧洲/.test(text),
    },
    {
        name: 'India equities',
        timezone: 'Asia/Kolkata',
        windows: [{ start: minutes(9, 15), end: minutes(15, 30) }],
        match: (text) => /nse|bse|印度/.test(text),
    },
    {
        name: 'Australia equities',
        timezone: 'Australia/Sydney',
        windows: [{ start: minutes(10, 0), end: minutes(16, 0) }],
        match: (text) => /asx|澳大利亚|澳洲/.test(text),
    },
    {
        name: 'Canada equities',
        timezone: 'America/Toronto',
        windows: [{ start: minutes(9, 30), end: minutes(16, 0) }],
        match: (text) => /tsx|加拿大/.test(text),
    },
    {
        name: 'Brazil equities',
        timezone: 'America/Sao_Paulo',
        windows: [{ start: minutes(10, 0), end: minutes(17, 0) }],
        match: (text) => /b3 exchange|巴西/.test(text),
    },
    {
        name: 'Taiwan equities',
        timezone: 'Asia/Taipei',
        windows: [{ start: minutes(9, 0), end: minutes(13, 30) }],
        match: (text) => /twse|台湾/.test(text),
    },
];

function isCryptoMarket(text: string): boolean {
    return /crypto|加密|binance|coinbase|okx|bybit|kraken|btc|eth|usdt/.test(text);
}

function isBroadWeekdayMarket(text: string): boolean {
    return /forex|fx|外汇|cme|ice|comex|nymex|lme|cbot|期货|原油|天然气|贵金属|黄金|白银|铜|铝|镍|利率|国债/.test(text);
}

export function getTradingSessionStatus(order: TradingSessionOrder, at = new Date()): TradingSessionResult {
    const text = normalize(`${order.underlyingName || ''} ${order.underlyingCode || ''} ${order.market || ''} ${order.country || ''}`);

    if (isCryptoMarket(text)) {
        return { isOpen: true, reason: 'crypto_market_always_open', sessionName: 'Crypto 24/7' };
    }

    for (const rule of stockRules) {
        if (!rule.match(text)) continue;
        const parts = getZonedParts(at, rule.timezone);
        if (!isWeekday(parts.weekday)) {
            return { isOpen: false, reason: 'non_trading_session', sessionName: rule.name };
        }
        return {
            isOpen: inWindows(parts.minuteOfDay, rule.windows),
            reason: inWindows(parts.minuteOfDay, rule.windows) ? 'trading_session_open' : 'non_trading_session',
            sessionName: rule.name,
        };
    }

    if (isBroadWeekdayMarket(text)) {
        const parts = getZonedParts(at, 'UTC');
        return {
            isOpen: isWeekday(parts.weekday),
            reason: isWeekday(parts.weekday) ? 'broad_weekday_market_open' : 'non_trading_session',
            sessionName: 'Broad weekday market',
        };
    }

    return { isOpen: true, reason: 'unknown_market_passthrough', sessionName: 'Unknown market' };
}
