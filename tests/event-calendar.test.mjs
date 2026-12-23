import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventCalendarUrl, getEventTimeZone, parseEventDate, parseEventTime } from '../src/lib/eventCalendar.ts';

test('calendar accepts human-readable, ISO and Indian numeric dates and validates calendar days', () => {
  assert.deepEqual(parseEventDate('31st January 2027'),{year:2027,month:1,day:31});
  assert.deepEqual(parseEventDate('March 14th 2027'),{year:2027,month:3,day:14});
  assert.deepEqual(parseEventDate('Friday, March 19, 2027'),{year:2027,month:3,day:19});
  assert.deepEqual(parseEventDate('Mar 20 2027'),{year:2027,month:3,day:20});
  assert.deepEqual(parseEventDate('2027-02-01'),{year:2027,month:2,day:1});
  assert.deepEqual(parseEventDate('01/02/2027'),{year:2027,month:2,day:1});
  assert.equal(parseEventDate('31 February 2027'),null);
  assert.equal(parseEventDate('February 29th 2027'),null);
  assert.deepEqual(parseEventTime('7:00 PM onwards'),{hours:19,minutes:0});
  assert.deepEqual(parseEventTime('19:00'),{hours:19,minutes:0});
  assert.deepEqual(parseEventTime('12 AM'),{hours:0,minutes:0});
  assert.equal(parseEventTime('25:30'),null);
});

test('calendar uses venue time zone and absolute time, regardless of viewer location', () => {
  const event={eventName:'Wedding',date:'31 January 2027',startTime:'7 PM',venueName:'Example Hotel',city:'Mumbai, India',calendarTitle:'Wedding',calendarDescription:'Wedding',mapsUrl:''};
  const url=new URL(getEventCalendarUrl(event));
  assert.equal(url.searchParams.get('dates'),'20270131T133000Z/20270131T153000Z');
  assert.equal(url.searchParams.get('ctz'),'Asia/Kolkata');
  const dubai=new URL(getEventCalendarUrl({...event,city:'Dubai',date:'2027-02-01',startTime:'19:00'}));
  assert.equal(dubai.searchParams.get('dates'),'20270201T150000Z/20270201T170000Z');
  assert.equal(getEventTimeZone({...event,city:'Unknown',eventTimeZone:'Asia/Dhaka'}),'Asia/Dhaka');
  assert.equal(getEventCalendarUrl({...event,city:'Unknown'}),undefined);
  assert.equal(getEventCalendarUrl({...event,city:'London',date:'28 March 2027',startTime:'1:30 AM'}),undefined);
  const texas=new URL(getEventCalendarUrl({...event,city:'Red Oak, TX',eventTimeZone:'America/Chicago',date:'March 14th 2027',startTime:'12:30PM'}));
  assert.equal(texas.searchParams.get('dates'),'20270314T173000Z/20270314T193000Z');
  assert.equal(texas.searchParams.get('ctz'),'America/Chicago');
});
