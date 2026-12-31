import { Button } from "@/components/ui/button";
import { ContactForm } from "@/components/contact-form";
import { safeMailtoHref } from "@/lib/safe-url";

const places = [["Pratap Nagar", "267/224, Sector 26, Pratap Nagar, Sanganer, Jaipur 302033"], ["Sitapura", "RIICO, Sitapura Industrial Area, Sanganer, Jaipur 302033"]];

export default function Page() {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  const mailtoHref = safeMailtoHref(email);
  return <div className="space-y-5">
    <h1 className="canvas-title text-4xl font-semibold tracking-tight">Contact us</h1>
    <div className="grid items-start gap-5 md:grid-cols-2">
      <div className="glass space-y-4 rounded-3xl p-6">
        <p className="font-semibold">Mr. Neeraj Sharma</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild className="rounded-full"><a href="tel:+919414695652">Call 94146 95652</a></Button>
          <Button asChild variant="secondary" className="rounded-full"><a href="https://wa.me/919414695652">WhatsApp</a></Button>
        </div>
        {mailtoHref && <a className="block underline" href={mailtoHref}>{email}</a>}
      </div>
      <ContactForm />
    </div>
    <div className="grid gap-5 md:grid-cols-2">{places.map(([name, address]) =>
      <section key={name} className="glass rounded-3xl p-4">
        <h2 className="font-semibold">{name}</h2><p className="mb-3 text-sm text-muted-foreground">{address}</p>
        <iframe title={`Map of ${name}`} loading="lazy" className="h-64 w-full rounded-2xl" src={`https://maps.google.com/maps?q=${encodeURIComponent(address)}&output=embed`} />
      </section>)}</div>
  </div>;
}
