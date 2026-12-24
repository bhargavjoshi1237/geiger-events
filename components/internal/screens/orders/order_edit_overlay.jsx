"use client";

import React, { useState } from "react";

import { Dialog, DialogContent, DialogTitle } from "@geiger/ui/dialog";
import { WorkspaceUrlContext, useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";

import { OrderEditScreen } from "./order_edit_screen";

const keepOpen = (e) => e.preventDefault();

// The order editor over the whole window. Its open section stays out of the address, which belongs to the event editor underneath.
export function OrderEditOverlay(props) {
  const url = useWorkspaceUrl();
  const [section, setSection] = useState("");

  return (
    <Dialog open onOpenChange={(open) => !open && props.onBack()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        // Escape would throw away what was typed; "All Orders" leaves.
        onEscapeKeyDown={keepOpen}
        className="inset-0 block h-dvh max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-none border-0 bg-background p-4 lg:overflow-hidden lg:py-6"
      >
        <DialogTitle className="sr-only">Edit order</DialogTitle>
        <WorkspaceUrlContext.Provider value={{ ...url, section, setSection }}>
          <OrderEditScreen {...props} />
        </WorkspaceUrlContext.Provider>
      </DialogContent>
    </Dialog>
  );
}
