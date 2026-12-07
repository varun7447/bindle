'use client';

import { Calendar, DateField, DatePicker, Label } from '@heroui/react';
import { parseDate } from '@internationalized/date';

export function LedgerDatePicker({ defaultValue }: { defaultValue: string }) {
  return (
    <DatePicker name="day" defaultValue={parseDate(defaultValue)} isRequired className="ledger-day-field">
      <Label className="visually-hidden">Another day</Label>
      <DateField.Group fullWidth className="ledger-day-field-group">
        <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
        <DateField.Suffix>
          <DatePicker.Trigger>
            <DatePicker.TriggerIndicator />
          </DatePicker.Trigger>
        </DateField.Suffix>
      </DateField.Group>
      <DatePicker.Popover className="ledger-date-popover">
        <Calendar aria-label="Choose ledger day">
          <Calendar.Header>
            <Calendar.Heading />
            <Calendar.NavButton slot="previous" />
            <Calendar.NavButton slot="next" />
          </Calendar.Header>
          <Calendar.Grid>
            <Calendar.GridHeader>
              {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
            </Calendar.GridHeader>
            <Calendar.GridBody>{(date) => <Calendar.Cell date={date} />}</Calendar.GridBody>
          </Calendar.Grid>
        </Calendar>
      </DatePicker.Popover>
    </DatePicker>
  );
}
