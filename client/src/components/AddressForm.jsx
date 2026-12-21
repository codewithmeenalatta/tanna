import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field } from './ui';

export const EMPTY_ADDRESS = { label: 'Home', fullName: '', phone: '', line1: '', line2: '', city: '', state: '', pincode: '', isDefault: false };

export const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
  'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Lakshadweep',
];

/** Controlled-on-submit address form. `errors` uses the API's { field: [message] } shape. */
export default function AddressForm({ initial, onSubmit, submitLabel, busy, errors = {}, onCancel, idPrefix = 'addr' }) {
  const { t } = useTranslation();
  const [form, setForm] = useState({ ...EMPTY_ADDRESS, ...initial });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const input = (key, labelKey, props = {}) => {
    const id = `${idPrefix}-${key}`;
    return (
      <Field id={id} label={t(labelKey)} error={errors[key]?.[0]} optional={props.optional}>
        <input
          id={id}
          className="field"
          value={form[key]}
          onChange={set(key)}
          required={!props.optional}
          aria-invalid={Boolean(errors[key])}
          aria-describedby={errors[key] ? `${id}-error` : undefined}
          {...props.attrs}
        />
      </Field>
    );
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(form);
      }}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {input('fullName', 'checkout.fullName', { attrs: { autoComplete: 'name' } })}
        {input('phone', 'checkout.phone', { attrs: { autoComplete: 'tel-national', inputMode: 'tel', placeholder: '98765 43210' } })}
      </div>
      {input('line1', 'checkout.line1', { attrs: { autoComplete: 'address-line1' } })}
      {input('line2', 'checkout.line2', { optional: true, attrs: { autoComplete: 'address-line2' } })}
      <div className="grid gap-4 sm:grid-cols-3">
        {input('city', 'checkout.city', { attrs: { autoComplete: 'address-level2' } })}
        <Field id={`${idPrefix}-state`} label={t('checkout.state')} error={errors.state?.[0]}>
          <select id={`${idPrefix}-state`} className="field" value={form.state} onChange={set('state')} required autoComplete="address-level1">
            <option value="">—</option>
            {STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </Field>
        {input('pincode', 'checkout.pincode', { attrs: { autoComplete: 'postal-code', inputMode: 'numeric', maxLength: 6 } })}
      </div>
      <fieldset className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <legend className="sr-only">{t('checkout.label')}</legend>
        <span className="text-sm text-taupe">{t('checkout.label')}</span>
        {[
          ['Home', 'checkout.labelHome'],
          ['Work', 'checkout.labelWork'],
        ].map(([value, key]) => (
          <label key={value} className="flex min-h-9 items-center gap-2 text-[15px]">
            <input type="radio" name={`${idPrefix}-label`} className="size-4 accent-jade" checked={form.label === value} onChange={() => setForm((f) => ({ ...f, label: value }))} />
            {t(key)}
          </label>
        ))}
        <label className="flex min-h-9 items-center gap-2 text-[15px]">
          <input type="checkbox" className="size-4 accent-jade" checked={form.isDefault} onChange={set('isDefault')} />
          {t('checkout.makeDefault')}
        </label>
      </fieldset>
      <div className="flex gap-3 pt-1">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {submitLabel}
        </button>
        {onCancel ? (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t('common.cancel')}
          </button>
        ) : null}
      </div>
    </form>
  );
}

export function AddressText({ address }) {
  return (
    <address className="not-italic leading-relaxed">
      <span className="font-medium">{address.fullName}</span>
      <br />
      {address.line1}
      {address.line2 ? `, ${address.line2}` : ''}
      <br />
      {address.city}, {address.state} {address.pincode}
      <br />
      <span className="text-taupe">{address.phone}</span>
    </address>
  );
}
