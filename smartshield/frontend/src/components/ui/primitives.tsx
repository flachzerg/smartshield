import * as React from "react";
import "./ui.css";

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

export type ButtonVariant = "default" | "outline" | "secondary" | "ghost" | "destructive" | "amber";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/** Unified shadcn-style button primitive with consistent radius, height and focus ring. */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "outline", size = "md", type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn("ui-btn", className)}
      {...props}
    />
  );
});

export type BadgeVariant = "default" | "secondary" | "outline" | "danger" | "good" | "amber" | "cite";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

/** Unified shadcn-style badge primitive for semantic tags, counts and statuses. */
export function Badge({ className, variant = "secondary", ...props }: BadgeProps) {
  return <span data-slot="badge" data-variant={variant} className={cn("ui-badge", className)} {...props} />;
}

/** Unified shadcn-style card container with disciplined border, radius and elevation. */
export function Card({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section data-slot="card" className={cn("ui-card", className)} {...props} />;
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="card-header" className={cn("ui-card-header", className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 data-slot="card-title" className={cn("ui-card-title", className)} {...props} />;
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div data-slot="card-content" className={cn("ui-card-content", className)} {...props} />;
}

export function Separator({
  className,
  orientation = "horizontal",
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { orientation?: "horizontal" | "vertical" }) {
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      data-slot="separator"
      data-orientation={orientation}
      className={cn("ui-separator", className)}
      {...props}
    />
  );
}
