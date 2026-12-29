import { createSignal } from 'solid-js';
import Input from '../../../src/components/ui/Input';

export default function InputRadioHarness() {
  const [selected, setSelected] = createSignal('first');
  const onGroupChange = (next: string | number | undefined) => setSelected(String(next));
  return (
    <>
      <label><Input type="radio" value="first" checked={false} group={selected()} className="" bare={false} attributes={{}} ariaLabel="First option" onInput={() => {}} onChange={() => {}} onCheckedChange={() => {}} onGroupChange={onGroupChange} onElementChange={() => {}} /></label>
      <label><Input type="radio" value="second" checked={false} group={selected()} className="" bare={false} attributes={{}} ariaLabel="Second option" onInput={() => {}} onChange={() => {}} onCheckedChange={() => {}} onGroupChange={onGroupChange} onElementChange={() => {}} /></label>
      <output data-testid="selected-option">{selected()}</output>
    </>
  );
}
