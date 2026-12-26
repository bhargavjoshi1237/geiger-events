"use client";

import { useState } from "react";
import { Button } from "@geiger/ui/button";
import { ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@geiger/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const defaultOptions = [
  { value: "1d", label: "Last 1 day" },
  { value: "1w", label: "Last 1 week" },
  { value: "1m", label: "Last 1 month" },
];

export default function FilterDropdown({
  value: controlledValue,
  onValueChange,
  options = defaultOptions,
  placeholder = "Select filter",
  height = "h-9",
}) {
  const [internalFilter, setInternalFilter] = useState(options[0]?.value || "1d");

  const filter = controlledValue !== undefined ? controlledValue : internalFilter;

  const handleValueChange = (newValue) => {
    if (onValueChange) {
      onValueChange(newValue);
    } else {
      setInternalFilter(newValue);
    }
  };

  const getFilterLabel = (filterValue) => {
    const option = options.find((opt) => opt.value === filterValue);
    return option?.label || placeholder;
  };

  return (
    <div className="flex min-w-0 items-center gap-4">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            className={cn(
              "min-w-0 max-w-full shrink rounded-lg border-border bg-surface-card px-3 @max-[280px]:gap-0 @max-[280px]:px-2 @max-[280px]:has-[>svg]:px-2 text-xs font-medium text-foreground hover:bg-surface-subtle",
              height,
            )}
          >
            <span className="truncate">{getFilterLabel(filter)}</span>
            <ChevronDown className="ml-1 h-3.5 w-3.5 shrink-0 text-text-secondary" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="bg-surface-subtle border-border text-foreground">
          <DropdownMenuRadioGroup value={filter} onValueChange={handleValueChange}>
            {options.map((option) => (
              <DropdownMenuRadioItem
                key={option.value}
                value={option.value}
                className="text-xs focus:bg-surface-hover focus:text-foreground cursor-pointer"
              >
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
