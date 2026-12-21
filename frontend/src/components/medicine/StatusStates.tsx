import { AlertCircle, SearchX } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api";

export function LoadingCardGrid({ count = 4 }: { count?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading content" className="grid gap-4 sm:grid-cols-2">
      <progress className="sr-only" aria-label="Loading" />
      {Array.from({ length: count }).map((_, index) => (
        <Card key={index}>
          <CardContent className="space-y-3 p-6">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-full" />
            <div className="flex gap-2 pt-2">
              <Skeleton className="h-9 w-28" />
              <Skeleton className="h-9 w-28" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function ErrorStateCard({
  title = "Unable to load data",
  error,
  onRetry,
}: {
  title?: string;
  error: unknown;
  onRetry?: () => void;
}) {
  const isApiErr = error instanceof ApiError;
  const message =
    error instanceof Error
      ? error.message
      : "An unexpected error occurred while contacting the backend API.";

  return (
    <Alert variant="error" role="alert">
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
        <div className="flex-1 space-y-2">
          <AlertTitle>{title}</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
          {isApiErr && error.status === 404 && (
            <p className="text-xs text-red-900/90">
              Endpoint <code className="rounded bg-red-100 px-1 py-0.5">{error.endpoint}</code> returned HTTP 404.
              Ensure the matching FastAPI route is available on your backend server.
            </p>
          )}
          {onRetry && (
            <div className="pt-1">
              <Button variant="outline" size="sm" onClick={onRetry}>
                Try again
              </Button>
            </div>
          )}
        </div>
      </div>
    </Alert>
  );
}

export function EmptyStateCard({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
        <SearchX className="h-9 w-9 text-slate-400" aria-hidden="true" />
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        <p className="max-w-md text-sm text-slate-600">{description}</p>
        {actionLabel && onAction && (
          <Button variant="secondary" onClick={onAction}>
            {actionLabel}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
