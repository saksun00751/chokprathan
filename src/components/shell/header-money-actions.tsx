"use client";

import { usePathname } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { stripLocale } from "@/i18n/config";
import { useI18n } from "@/i18n/client";

/** Deposit and withdraw in the header, except on the home page, where the wallet card already has both. */
export function HeaderMoneyActions() {
  const { t } = useI18n();
  if (stripLocale(usePathname()) === "/") return null;
  return (
    <div className="hidden gap-2 md:flex">
      <ButtonLink href="/wallet/deposit" size="sm">
        {t.site.account.deposit}
      </ButtonLink>
      <ButtonLink href="/wallet/withdraw" variant="secondary" size="sm">
        {t.site.account.withdraw}
      </ButtonLink>
    </div>
  );
}
