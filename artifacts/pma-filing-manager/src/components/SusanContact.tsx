import { Mail, Phone } from "lucide-react";

export function SusanContact() {
  return (
    <div
      className="flex flex-wrap items-center justify-center gap-4 py-3 px-4 rounded-md border bg-card text-sm"
      data-testid="contact-susan-bar"
    >
      <span className="text-muted-foreground font-medium">
        Need help? Contact Susan:
      </span>
      <a
        href="tel:5853664236"
        className="inline-flex items-center gap-1.5 text-green-600 dark:text-green-400 font-medium hover-elevate rounded-md px-2 py-1"
        data-testid="link-susan-phone"
      >
        <Phone className="h-4 w-4" />
        585-366-4236
      </a>
      <a
        href="mailto:susan@carltontax.com"
        className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-medium hover-elevate rounded-md px-2 py-1"
        data-testid="link-susan-email"
      >
        <Mail className="h-4 w-4" />
        susan@carltontax.com
      </a>
    </div>
  );
}
