import type { Metadata } from 'next';
import { needStore } from '@/lib/page';
import { prettyPhone, waLink } from '@/lib/format';
import Icon from '@/components/icons';
import FormMsg from '@/components/FormMsg';
import { sendMessageAction } from '@/app/actions';

export async function generateMetadata(): Promise<Metadata> { const s = await needStore(); return { title: s.settings.contact.heading || 'Contact us', alternates: { canonical: '/contact' } }; }

export default async function Contact() {
  const s = await needStore();
  const c = s.settings.contact, f = c.fields;
  const opt = (req: boolean) => (req ? null : <span className="opt-tag">(optional)</span>);
  return (
    <>
      <div className="wrap">
        <div className="coll-head" style={{ paddingTop: 32 }}><h1>{c.heading}</h1>{c.text ? <p className="muted" style={{ marginTop: 8, maxWidth: 640 }}>{c.text}</p> : null}</div>
        <div className="contact-grid">
          <div className="panel"><FormMsg action={sendMessageAction} button="Send message" successReplaces>
            <div className="field"><label htmlFor="cn">Name</label><input id="cn" name="name" autoComplete="name" required maxLength={100} /></div>
            {f.phone.show || f.email.show ? <div className="row2">
              {f.phone.show ? <div className="field"><label htmlFor="cp">Phone number {opt(f.phone.required)}</label><input id="cp" name="phone" inputMode="tel" autoComplete="tel" placeholder="03XX XXXXXXX" required={f.phone.required} /></div> : null}
              {f.email.show ? <div className="field"><label htmlFor="ce">Email {opt(f.email.required)}</label><input id="ce" name="email" type="email" autoComplete="email" required={f.email.required} /></div> : null}
            </div> : null}
            {f.subject.show ? <div className="field"><label htmlFor="cs">Subject {opt(f.subject.required)}</label><input id="cs" name="subject" maxLength={150} required={f.subject.required} /></div> : null}
            <div className="field"><label htmlFor="cm">Message</label><textarea id="cm" name="message" rows={6} required maxLength={3000} /></div>
          </FormMsg></div>
          {c.showWhatsapp ? <div className="contact-cards">
            {s.whatsapp ? <a href={waLink(s.whatsapp)} target="_blank" rel="noopener"><span className="ic"><Icon name="wa" /></span><span><b>WhatsApp</b><span>{prettyPhone(s.whatsapp)} · fastest reply</span></span></a> : null}
            {s.phone ? <a href={'tel:' + s.phone}><span className="ic"><Icon name="phone" /></span><span><b>Call us</b><span>{prettyPhone(s.phone)}</span></span></a> : null}
            {s.email ? <a href={'mailto:' + s.email}><span className="ic"><Icon name="mail" /></span><span><b>Email</b><span>{s.email}</span></span></a> : null}
            {s.settings.general.address ? <div><span className="ic"><Icon name="pin" /></span><span><b>Address</b><span>{s.settings.general.address}</span></span></div> : null}
          </div> : null}
        </div>
      </div>
      {c.showMap && c.mapQuery ? <iframe className="map-full" title={'Map: ' + c.mapQuery} loading="lazy" referrerPolicy="no-referrer-when-downgrade" src={'https://www.google.com/maps?output=embed&q=' + encodeURIComponent(c.mapQuery)} /> : null}
    </>
  );
}
