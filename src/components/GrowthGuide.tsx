import './GrowthGuide.css';
import { eventGuidePath, rsvpGuidePath } from '../lib/publicGrowthPages';

const events = ['Haldi','Mehendi','Sangeet','Wedding','Reception'];

function EventGuide() {
  return <>
    <p>Yes. With Shaadi Nyota Pro, assign wedding functions to each household and share a personalised link. Each household sees the events it was invited to and can RSVP for those functions.</p>
    <h2>Build your invitation list by household</h2>
    <ol>
      <li>Add each household once. Record how many people the invitation covers.</li>
      <li>Open the household in Guests &amp; Invitations and select its functions. For a smaller function, set the number of seats for that event.</li>
      <li>Copy and preview each family’s personalised link. Check the event list before sharing it.</li>
      <li>Use Invite on WhatsApp to open the message, then review it and press Send in WhatsApp.</li>
    </ol>
    <h2>Example with five functions and two households</h2>
    <table><thead><tr><th scope="col">Function</th><th scope="col">Sharma family</th><th scope="col">Mehta family</th></tr></thead>
      <tbody>{events.map((event,index) => <tr key={event}><th scope="row">{event}</th><td>4 seats</td><td>{index < 3 ? 'No invitation' : '3 seats'}</td></tr>)}</tbody>
    </table>
    <p>The Sharma link shows all five functions. The Mehta link shows only Wedding and Reception. These are fictional examples.</p>
    <h2>Frequently asked questions</h2>
    <h3>Do I need Pro for personalised schedules?</h3>
    <p>Yes. Basic includes a shared wedding website link. Pro includes guest lists, personalised schedules and event-wise RSVP.</p>
    <h3>Does Shaadi Nyota send the WhatsApp message?</h3>
    <p>The dashboard opens the prepared message in WhatsApp. You choose when to press Send.</p>
    <p><a href={rsvpGuidePath}>Learn how to count RSVPs for each event</a></p>
  </>;
}

function RsvpGuide() {
  return <>
    <p>Count Wedding and Reception separately. In Shaadi Nyota Pro, guests reply for each event they can see, and the host dashboard shows the headcount for each function.</p>
    <h2>Read invited, confirmed and pending seats separately</h2>
    <p>Invited seats are the places offered to a household. Confirmed seats are the people attending. Pending seats are places in an invitation that hasn’t received an answer for that event. A decline belongs in a separate count.</p>
    <h2>Example with the Sharma and Mehta families</h2>
    <p>Sharma has four seats and confirms all four for Wedding. They haven’t replied to Reception. Mehta has three seats, confirms two for Wedding, and declines Reception.</p>
    <table><thead><tr><th scope="col">Function</th><th scope="col">Invited seats</th><th scope="col">Confirmed</th><th scope="col">Pending</th><th scope="col">Declined seats</th></tr></thead>
      <tbody><tr><th scope="row">Wedding</th><td>7</td><td>6</td><td>0</td><td>1</td></tr>
        <tr><th scope="row">Reception</th><td>7</td><td>0</td><td>4</td><td>3</td></tr></tbody>
    </table>
    <h2>Frequently asked questions</h2>
    <h3>Where do guests reply?</h3>
    <p>Guests open their personalised invitation and answer for each function. The host checks the totals in the RSVP dashboard.</p>
    <h3>Can I remind a household that hasn’t replied?</h3>
    <p>Use Remind on WhatsApp in your dashboard. Review the message and press Send in WhatsApp.</p>
    <p><a href={eventGuidePath}>See how to assign different events to each family</a> · <a href="/#pricing">Compare Basic and Pro</a></p>
  </>;
}

export default function GrowthGuide({ path, heading }: { path: string; heading: string }) {
  return <main className="growth-guide">
    <nav aria-label="Breadcrumb"><a href="/">Shaadi Nyota</a> <span aria-hidden="true">›</span> <span>Guide</span></nav>
    <article>
      <h1>{heading}</h1>
      <p className="growth-guide-date">Updated <time dateTime="2026-12-27">27 December 2026</time></p>
      {path === eventGuidePath ? <EventGuide /> : <RsvpGuide />}
      <p><a className="growth-guide-cta" href="/templates/classic-envelope">Compare two family invites</a></p>
    </article>
  </main>;
}
