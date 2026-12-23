import { AlertCircle, RefreshCw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { LoadingCardGrid } from "@/components/medicine/StatusStates";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";

export function RouteLoadingFallback() {
  return (
    <PageLayout>
      <div className="space-y-6 py-2">
        <LoadingCardGrid count={4} />
      </div>
    </PageLayout>
  );
}

interface BoundaryProps {
  routeKey: string;
  children: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
}

function RouteErrorFallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguage();

  return (
    <PageLayout>
      <section
        role="alert"
        className="mx-auto max-w-xl space-y-4 rounded-lg border border-red-200 bg-white p-6 text-[#172F27]"
      >
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
          <div className="space-y-1.5">
            <h1 id="main-heading" tabIndex={-1} className="text-lg font-bold text-[#172F27]">
              {t("status.chunkLoadTitle")}
            </h1>
            <p className="text-sm leading-relaxed text-[#485D55]">{t("status.chunkLoadDesc")}</p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap">
          <Button type="button" onClick={onRetry}>
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("status.reloadPage")}</span>
          </Button>
          <Link
            to="/"
            className="inline-flex min-h-[48px] touch-manipulation items-center justify-center rounded-lg border border-[#6E857D] bg-white px-4 py-2 text-sm font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
          >
            {t("loginPage.backHome")}
          </Link>
        </div>
      </section>
    </PageLayout>
  );
}

export class RouteErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error fallback UI handles recovery without exposing internals
  }

  componentDidUpdate(prevProps: BoundaryProps) {
    if (this.state.hasError && prevProps.routeKey !== this.props.routeKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <RouteErrorFallback
          onRetry={() => {
            if (typeof window !== "undefined") {
              window.location.reload();
            } else {
              this.setState({ hasError: false });
            }
          }}
        />
      );
    }
    return this.props.children;
  }
}
