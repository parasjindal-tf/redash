import { isEqual } from "lodash";
import React, { useEffect, useRef } from "react";
import ErrorBoundary, { ErrorMessage } from "@/components/ErrorBoundary";
import { RendererPropTypes } from "@/visualizations/prop-types";
import registeredVisualizations from "@/visualizations/registeredVisualizations";

/*
(ts-migrate) TODO: Migrate the remaining prop types
...RendererPropTypes
*/
type Props = {
  type: string;
  addonBefore?: React.ReactNode;
  addonAfter?: React.ReactNode;
  referencedQueries?: Record<string, any>;
  skipPreprocessor?: boolean;
} & typeof RendererPropTypes;

export default function Renderer({
  type,
  data,
  options: optionsProp,
  visualizationName,
  addonBefore,
  addonAfter,
  referencedQueries,
  skipPreprocessor,
  ...otherProps
}: Props) {
  const lastOptions = useRef();
  const errorHandlerRef = useRef();

  // @ts-expect-error ts-migrate(7053) FIXME: Element implicitly has an 'any' type because expre... Remove this comment to see the full error message
  const { Renderer, getOptions } = registeredVisualizations[type];

  useEffect(() => {
    if (errorHandlerRef.current) {
      // @ts-expect-error ts-migrate(2532) FIXME: Object is possibly 'undefined'.
      errorHandlerRef.current.reset();
    }
  }, [optionsProp, data]);

  let processedData = data;
  let preprocessorError: string | null = null;
  const opts = optionsProp as any;
  const rawData = data as any;
  if (!skipPreprocessor && opts && opts.preProcessorCode) {
    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function(
        "data",
        "queries",
        opts.preProcessorCode + "\nreturn preprocess(data, queries);"
      );
      const result = fn(
        { columns: rawData.columns, rows: [...rawData.rows] },
        referencedQueries || {}
      );
      if (result && result.columns && result.rows) {
        processedData = result;
      }
    } catch (e: any) {
      preprocessorError = e.message || String(e);
    }
  }

  let options = getOptions(optionsProp, processedData);
  if (isEqual(lastOptions.current, options)) {
    options = lastOptions.current;
  }
  lastOptions.current = options;

  return (
    <div className="visualization-renderer">
      {addonBefore}
      {preprocessorError && (
        <div style={{ color: "#ff4d4f", fontSize: 12, padding: "6px 10px", background: "#fff2f0", border: "1px solid #ffccc7", borderRadius: 4, marginBottom: 6 }}>
          <strong>Preprocessor error:</strong> {preprocessorError}
        </div>
      )}
      {/* @ts-expect-error ts-migrate(2769) FIXME: No overload matches this call. */}
      <ErrorBoundary
        ref={errorHandlerRef}
        renderError={() => <ErrorMessage>Error while rendering visualization.</ErrorMessage>}
      >
        <div className="visualization-renderer-wrapper">
          <Renderer options={options} data={processedData} visualizationName={visualizationName} {...otherProps} />
        </div>
      </ErrorBoundary>
      {addonAfter}
    </div>
  );
}
