'use client';

import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import Button from './Button';

export default class SectionErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, refId: '' };
  }

  static getDerivedStateFromError() {
    return {
      hasError: true,
      refId: Math.random().toString(36).slice(2, 10).toUpperCase(),
    };
  }

  componentDidCatch(error) {
    if (typeof console !== 'undefined') {
      console.error(`[section-error:${this.state.refId}]`, error?.message || 'Section render failed');
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="of-surface-card p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-[#fecdd3] bg-[#fff1f2]"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#be123c]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <h3 className="text-[15px] font-semibold text-[#9f1239]">
                {this.props.title || 'This section could not be displayed'}
              </h3>
              <p className="mt-1 text-[13px] text-[#9f1239]/90">
                Try reloading this section. Reference ID: <span className="font-mono">{this.state.refId}</span>
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => this.setState({ hasError: false, refId: '' })}
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Try again
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
