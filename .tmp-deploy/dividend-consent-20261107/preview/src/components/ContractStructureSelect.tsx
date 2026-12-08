import NstSelect from './NstSelect';

type ContractStructure = 'option' | 'spread' | 'winwin';

const options: Array<{ value: ContractStructure; label: string }> = [
  { value: 'option', label: '期权结构' },
  { value: 'spread', label: '差价结构' },
  { value: 'winwin', label: '共赢结构' },
];

export default function ContractStructureSelect({
  value,
  onChange,
}: {
  value: ContractStructure;
  onChange: (value: ContractStructure) => void;
}) {
  return <NstSelect value={value} onChange={(nextValue) => onChange(nextValue as ContractStructure)} options={options} />;
}
