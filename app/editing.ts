export type EditProps = {
  entry: string;
  label: string;
  index?: number;
  scope?: 'profile' | 'homeResearch' | undefined;
};
export const editing = false;
export function useEditing() {
  return false;
}
export const Edit: (props: EditProps) => null = () => null;
