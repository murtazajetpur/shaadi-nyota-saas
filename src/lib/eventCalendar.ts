import type { WeddingEvent } from '../data/sampleWeddingData';

const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function parseEventDate(value: string) {
    const label = value.trim().replace(/^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+/i, '');
    let year: number, month: number, day: number;
    let parts = label.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (parts) {
        [, year, month, day] = parts.map(Number);
    } else if ((parts = label.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) {
        [, day, month, year] = parts.map(Number);
    } else {
        const dayFirst = label.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+),?\s+(\d{4})$/i);
        const monthFirst = label.match(/^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i);
        if (!dayFirst && !monthFirst) return null;
        const dayLabel = dayFirst?.[1] ?? monthFirst?.[2];
        const monthLabel = dayFirst?.[2] ?? monthFirst?.[1] ?? '';
        const yearLabel = dayFirst?.[3] ?? monthFirst?.[3];
        day = Number(dayLabel);
        const name = monthLabel.toLowerCase();
        month = months.findIndex((item) => item === name || item.slice(0, 3) === name) + 1;
        year = Number(yearLabel);
    }
    if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return { year, month, day };
}

export function parseEventTime(value: string) {
    const parts = value.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s+onwards?)?$/i);
    if (!parts) return null;
    let hours = Number(parts[1]);
    const minutes = Number(parts[2] ?? '0');
    const meridiem = parts[3]?.toLowerCase();
    if (minutes > 59 || (meridiem ? hours < 1 || hours > 12 : hours > 23)) return null;
    if (meridiem) hours = hours % 12 + (meridiem === 'pm' ? 12 : 0);
    return { hours, minutes };
}

const venueTimeZones: Array<[RegExp, string]> = [
    [/\b(india|mumbai|bombay|delhi|new delhi|pune|hyderabad|bengaluru|bangalore|kolkata|calcutta|ahmedabad|chennai|jaipur|surat|nagpur|lucknow|indore|kochi|goa|udaipur|rajkot|vadodara)\b/i, 'Asia/Kolkata'],
    [/\b(uae|united arab emirates|dubai|abu dhabi|sharjah|ajman|fujairah|ras al khaimah)\b/i, 'Asia/Dubai'],
    [/\b(bangladesh|dhaka|chittagong|chattogram|sylhet)\b/i, 'Asia/Dhaka'],
    [/\b(pakistan|karachi|lahore|islamabad)\b/i, 'Asia/Karachi'],
    [/\b(sri lanka|colombo)\b/i, 'Asia/Colombo'],
    [/\b(nepal|kathmandu)\b/i, 'Asia/Kathmandu'],
    [/\b(singapore)\b/i, 'Asia/Singapore'],
    [/\b(uk|united kingdom|london|manchester|birmingham|edinburgh)\b/i, 'Europe/London'],
    [/\b(new york city|new york|manhattan)\b/i, 'America/New_York'],
    [/\b(los angeles|san francisco|san diego)\b/i, 'America/Los_Angeles'],
    [/\b(chicago)\b/i, 'America/Chicago'],
];

export function isValidEventTimeZone(zone: string) {
    if (!zone || !/^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+$/.test(zone) && zone !== 'UTC') return false;
    try {
        new Intl.DateTimeFormat('en', { timeZone: zone }).format();
        return true;
    } catch {
        return false;
    }
}

export function getEventTimeZone(event: Pick<WeddingEvent, 'eventTimeZone' | 'city' | 'venueName'>) {
    if (event.eventTimeZone) return isValidEventTimeZone(event.eventTimeZone) ? event.eventTimeZone : '';
    // Use a single unambiguous location match. Couples can choose another zone.
    const location = event.city || event.venueName;
    const matches = venueTimeZones.filter(([pattern]) => pattern.test(location)).map(([, zone]) => zone);
    return new Set(matches).size === 1 ? matches[0] : '';
}

export const eventTimeZoneOptions = Array.from(new Set([
    '',
    ...venueTimeZones.map(([, zone]) => zone),
    'UTC',
    ...(typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []),
]));

function localTimeToUtc(year: number, month: number, day: number, hours: number, minutes: number, zone: string) {
    const expected = Date.UTC(year, month - 1, day, hours, minutes);
    const format = new Intl.DateTimeFormat('en-GB', {
        timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    const localTimestamp = (value: number) => {
        const parts = Object.fromEntries(format.formatToParts(new Date(value)).map(({ type, value }) => [type, Number(value)]));
        return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    };
    let candidate = expected;
    for (let attempt = 0; attempt < 4; attempt += 1) {
        const difference = expected - localTimestamp(candidate);
        if (difference === 0) return new Date(candidate);
        candidate += difference;
    }
    // A nonexistent local time (for example a daylight-saving jump) is invalid.
    return null;
}

export function getEventCalendarUrl(event: WeddingEvent, coupleDisplayName?: string) {
    const date = parseEventDate(event.date);
    const time = parseEventTime(event.startTime);
    const zone = getEventTimeZone(event);
    if (!date || !time || !zone) return undefined;
    const start = localTimeToUtc(date.year, date.month, date.day, time.hours, time.minutes, zone);
    if (!start) return undefined;
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const format = (value: Date) => value.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: coupleDisplayName ? [coupleDisplayName, event.eventName].join(' ').trim() : event.calendarTitle || event.eventName,
        details: [coupleDisplayName ? event.eventName + ' celebration for ' + coupleDisplayName + '.' : event.calendarDescription, event.mapsUrl].filter(Boolean).join('\n\n'),
        location: [event.venueName, event.city].filter(Boolean).join(', '),
        dates: format(start) + '/' + format(end),
        ctz: zone,
    });
    return 'https://calendar.google.com/calendar/render?' + params.toString();
}
