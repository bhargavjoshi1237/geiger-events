"use client";

import React, { useState } from "react";
import { FolderPlus, LockKeyhole, Plus } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { EmptyState } from "@/components/internal/shared/screen_kit";
import { CreateProjectDialog } from "@/components/internal/topbar/create_project_dialog";

// Shared gate states for the project-scoped workspace. Used by the /project
// resolver and the /project/[projectId] shell.

// Re-exported from the suite kit so every product's workspace gate shows the
// same animated mark. Kept as a named re-export rather than switching the ~14
// call sites to import from @geiger/ui directly, because the local path is the
// documented one for addon screens.
export { LoadingArea } from "@geiger/ui";

const Centred = ({ children }) => <div className="flex h-full min-h-[60dvh] w-full items-center justify-center p-6">{children}</div>;

// Shown to a teammate who was suspended or removed; the database refuses their reads and writes as well.
export function AccessPausedState({ projectName }) {
  return (
    <Centred>
      <EmptyState
        icon={LockKeyhole}
        title="Your access is off"
        description={`Someone on ${projectName || "this project"}'s team turned off your access. Ask an owner to turn it back on.`}
      />
    </Centred>
  );
}

export function NotInYourRoleState({ title }) {
  return (
    <Centred>
      <EmptyState icon={LockKeyhole} title={`${title} isn't part of your role`} description="Ask an owner or admin of this project if you need it." />
    </Centred>
  );
}

// Shown in place when the suite session has no projects; sign-in itself belongs to geiger-dash, never this app.
export function NoProjectsState() {
  const [createOpen, setCreateOpen] = useState(false);
  return (
    <div className="flex h-full min-h-[60dvh] w-full items-center justify-center p-6">
      <EmptyState
        icon={FolderPlus}
        title="No projects yet"
        description="A project holds your events, tickets and registrations. Create one to get started."
        action={
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-4 w-4" /> Create Project
          </Button>
        }
      />
      <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
