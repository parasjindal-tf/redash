import { isArray, indexOf, get, map, includes, every, some, toNumber, isNumber } from "lodash";
import moment from "moment";
import React from "react";
import PropTypes from "prop-types";
import Select from "antd/lib/select";
import InputNumber from "antd/lib/input-number";
import { formatColumnValue } from "@/lib/utils";

const ALL_VALUES = "###Redash::Filters::SelectAll###";
const NONE_VALUES = "###Redash::Filters::Clear###";

export const FilterType = PropTypes.shape({
  name: PropTypes.string.isRequired,
  friendlyName: PropTypes.string.isRequired,
  multiple: PropTypes.bool,
  current: PropTypes.oneOfType([PropTypes.any, PropTypes.arrayOf(PropTypes.any)]),
  values: PropTypes.arrayOf(PropTypes.any).isRequired,
  filterMode: PropTypes.oneOf(["select", "numeric", "date"]),
  operator: PropTypes.string,
  operand: PropTypes.number,
  operandMax: PropTypes.number,
  min: PropTypes.number,
  max: PropTypes.number,
});

export const FiltersType = PropTypes.arrayOf(FilterType);

const NUMERIC_OPERATORS = [
  { value: "=", label: "=" },
  { value: "!=", label: "≠" },
  { value: ">", label: ">" },
  { value: ">=", label: "≥" },
  { value: "<", label: "<" },
  { value: "<=", label: "≤" },
  { value: "between", label: "Between" },
];

function createFilterChangeHandler(filters, onChange) {
  return (filter, values) => {
    if (isArray(values)) {
      values = map(values, (value) => filter.values[toNumber(value.key)] || value.key);
    } else {
      const _values = filter.values[toNumber(values.key)];
      values = _values !== undefined ? _values : values.key;
    }

    if (filter.multiple && includes(values, ALL_VALUES)) {
      values = [...filter.values];
    }
    if (filter.multiple && includes(values, NONE_VALUES)) {
      values = [];
    }
    filters = map(filters, (f) => (f.name === filter.name ? { ...filter, current: values } : f));
    onChange(filters);
  };
}

function createNumericFilterChangeHandler(filters, onChange) {
  return (filter, updates) => {
    filters = map(filters, (f) => (f.name === filter.name ? { ...f, ...updates } : f));
    onChange(filters);
  };
}

export function filterData(rows, filters = []) {
  if (!isArray(rows)) {
    return [];
  }

  let result = rows;

  if (isArray(filters) && filters.length > 0) {
    result = result.filter((row) =>
      every(filters, (filter) => {
        const rowValue = row[filter.name];

        if (filter.filterMode === "numeric" && filter.operator && filter.operand !== null && filter.operand !== undefined) {
          const numRowValue = isNumber(rowValue) ? rowValue : parseFloat(rowValue);
          if (isNaN(numRowValue)) return false;
          const op = filter.operator;
          const operand = filter.operand;
          if (op === "=") return numRowValue === operand;
          if (op === "!=") return numRowValue !== operand;
          if (op === ">") return numRowValue > operand;
          if (op === ">=") return numRowValue >= operand;
          if (op === "<") return numRowValue < operand;
          if (op === "<=") return numRowValue <= operand;
          if (op === "between") {
            const operandMax = filter.operandMax;
            if (operandMax === null || operandMax === undefined) return true;
            return numRowValue >= operand && numRowValue <= operandMax;
          }
          return true;
        }

        const filterValues = isArray(filter.current) ? filter.current : [filter.current];
        return some(filterValues, (filterValue) => {
          if (moment.isMoment(rowValue)) {
            return rowValue.isSame(filterValue);
          }
          return filterValue === rowValue || String(rowValue) === filterValue;
        });
      })
    );
  }

  return result;
}

function NumericFilter({ filter, onChange }) {
  const handleOperatorChange = (operator) => {
    onChange(filter, { operator, operand: filter.operand, operandMax: filter.operandMax });
  };

  const handleOperandChange = (value) => {
    onChange(filter, { operand: value });
  };

  const handleOperandMaxChange = (value) => {
    onChange(filter, { operandMax: value });
  };

  return (
    <div className="col-sm-6 p-l-0 filter-container" data-test={`FilterName-${filter.name}`}>
      <label>{filter.friendlyName}</label>
      <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
        <Select
          style={{ width: 90 }}
          value={filter.operator || "="}
          onChange={handleOperatorChange}
        >
          {NUMERIC_OPERATORS.map((op) => (
            <Select.Option key={op.value} value={op.value}>
              {op.label}
            </Select.Option>
          ))}
        </Select>
        <InputNumber
          style={{ flex: 1 }}
          placeholder={filter.operator === "between" ? "Min" : "Value"}
          value={filter.operand}
          min={filter.min}
          max={filter.max}
          onChange={handleOperandChange}
        />
        {filter.operator === "between" && (
          <>
            <span style={{ color: "#999" }}>and</span>
            <InputNumber
              style={{ flex: 1 }}
              placeholder="Max"
              value={filter.operandMax}
              min={filter.min}
              max={filter.max}
              onChange={handleOperandMaxChange}
            />
          </>
        )}
      </div>
      <div style={{ fontSize: 11, color: "#999", marginTop: 2 }}>
        Range: {filter.min} – {filter.max}
      </div>
    </div>
  );
}

NumericFilter.propTypes = {
  filter: FilterType.isRequired,
  onChange: PropTypes.func.isRequired,
};

function SelectFilter({ filter, onChange }) {
  const options = map(filter.values, (value, index) => (
    <Select.Option key={index}>{formatColumnValue(value, get(filter, "column.type"))}</Select.Option>
  ));

  return (
    <div className="col-sm-6 p-l-0 filter-container" data-test={`FilterName-${filter.name}`}>
      <label>{filter.friendlyName}</label>
      {options.length === 0 && <Select className="w-100" disabled value="No values" />}
      {options.length > 0 && (
        <Select
          labelInValue
          className="w-100"
          mode={filter.multiple ? "multiple" : "default"}
          value={
            isArray(filter.current)
              ? map(filter.current, (value) => ({
                  key: `${indexOf(filter.values, value)}`,
                  label: formatColumnValue(value),
                }))
              : { key: `${indexOf(filter.values, filter.current)}`, label: formatColumnValue(filter.current) }
          }
          allowClear={filter.multiple}
          optionFilterProp="children"
          showSearch
          maxTagCount={3}
          maxTagTextLength={10}
          maxTagPlaceholder={(num) => `+${num.length} more`}
          onChange={(values) => onChange(filter, values)}
        >
          {!filter.multiple && options}
          {filter.multiple && [
            <Select.Option key={NONE_VALUES} data-test="ClearOption">
              <i className="fa fa-square-o m-r-5" aria-hidden="true" />
              Clear
            </Select.Option>,
            <Select.Option key={ALL_VALUES} data-test="SelectAllOption">
              <i className="fa fa-check-square-o m-r-5" aria-hidden="true" />
              Select All
            </Select.Option>,
            <Select.OptGroup key="Values" title="Values">
              {options}
            </Select.OptGroup>,
          ]}
        </Select>
      )}
    </div>
  );
}

SelectFilter.propTypes = {
  filter: FilterType.isRequired,
  onChange: PropTypes.func.isRequired,
};

function Filters({ filters, onChange }) {
  if (filters.length === 0) {
    return null;
  }

  const selectChangeHandler = createFilterChangeHandler(filters, onChange);
  const numericChangeHandler = createNumericFilterChangeHandler(filters, onChange);

  return (
    <div className="filters-wrapper" data-test="Filters">
      <div className="container bg-white">
        <div className="row">
          {map(filters, (filter) => {
            if (filter.filterMode === "numeric") {
              return <NumericFilter key={filter.name} filter={filter} onChange={numericChangeHandler} />;
            }
            return <SelectFilter key={filter.name} filter={filter} onChange={selectChangeHandler} />;
          })}
        </div>
      </div>
    </div>
  );
}

Filters.propTypes = {
  filters: FiltersType.isRequired,
  onChange: PropTypes.func,
};

Filters.defaultProps = {
  onChange: () => {},
};

export default Filters;
