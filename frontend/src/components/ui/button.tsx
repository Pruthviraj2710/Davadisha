import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-normal text-center leading-snug rounded-lg text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 min-h-[48px]",
  {
    variants: {
      variant: {
        default: "bg-[#145C46] text-white hover:bg-[#0F4635]",
        secondary: "bg-[#EAF2ED] text-[#172F27] hover:bg-[#DCE9E1] border border-[#C6D8CE]",
        outline: "border border-[#6E857D] bg-white text-[#172F27] hover:bg-[#EAF2ED]/60",
        ghost: "text-[#172F27] hover:bg-[#EAF2ED] hover:text-[#145C46]",
        destructive: "bg-red-700 text-white hover:bg-red-800",
      },
      size: {
        default: "px-4 py-2.5",
        sm: "min-h-[48px] rounded-md px-3.5 text-xs",
        lg: "min-h-[48px] rounded-lg px-6 text-base",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
);
Button.displayName = "Button";
