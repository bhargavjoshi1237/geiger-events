"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink, Globe } from "lucide-react";

import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { ScreenHeader, SectionCard, StatusPill, EmptyState } from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { LoadingArea } from "@geiger/ui";
import { useProject } from "@/context/project-context";
import { SUITE_ORIGIN } from "@/lib/desktop/config";
import { getOrgByProject, getOrgDomain, getOrgEntitlements, isProductUnlocked } from "@/lib/supabase/domains";
import { DOMAIN_STATUS_MAP } from "./constants";

// Root domain the subdomain sits under (matches geiger-dash env var).
const ROOT_DOMAIN = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "geiger.studio";

// Shows the organisation's web address. It is claimed and changed on the Geiger dashboard, so this screen only reads it.
export function CustomDomainsScreen() {
  const { project } = useProject();
  const projectId = project?.id;
  const [state, setState] = useState(null);

  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    (async () => {
      const org = await getOrgByProject(projectId);
      const included = org ? isProductUnlocked(getOrgEntitlements(org), "subdomain") : false;
      const domain = included ? await getOrgDomain(org.id) : null;
      if (alive) setState({ org, included, domain });
    })();
    return () => {
      alive = false;
    };
  }, [projectId]);

  const header = <ScreenHeader title="Custom Domains" description="Your organisation's web address." />;

  if (!state) {
    return (
      <MainScreenWrapper>
        {header}
        <LoadingArea panel label="Loading domain settings" />
      </MainScreenWrapper>
    );
  }

  const { org, included, domain } = state;
  return (
    <MainScreenWrapper>
      {header}

      {org ? (
        <SectionCard
          title="Subdomain"
          description={`Your organisation's address under ${ROOT_DOMAIN}. It is set on the Geiger dashboard.`}
          action={
            <Button asChild variant="outline" size="sm">
              <a href={`${SUITE_ORIGIN}/org`} target="_blank" rel="noreferrer">
                <ExternalLink className="h-4 w-4" /> Open dashboard
              </a>
            </Button>
          }
        >
          {domain ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium text-foreground">{`${domain.subdomain}.${ROOT_DOMAIN}`}</span>
              <StatusPill status={domain.status} map={DOMAIN_STATUS_MAP} />
            </div>
          ) : (
            <p className="text-sm text-text-secondary">
              {included ? "No subdomain claimed yet." : "Subdomains aren't part of this organisation's plan."}
            </p>
          )}
        </SectionCard>
      ) : (
        <div className="rounded-xl border border-border bg-surface-subtle">
          <EmptyState icon={Globe} title="Could not load domain settings" description="This project's organisation couldn't be read. Reload the page to try again." />
        </div>
      )}

      <SectionCard title="Your own domain">
        <p className="text-sm text-text-secondary">
          Serving event pages from a domain you own isn&apos;t available yet. Guests open your events on {ROOT_DOMAIN}; copy each event&apos;s link from its Event link tab.
        </p>
      </SectionCard>
    </MainScreenWrapper>
  );
}

export default CustomDomainsScreen;
