import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./Button";

const meta: Meta<typeof Button> = {
  title: "部品/ボタン",
  component: Button,
  args: { children: "保存" },
};
export default meta;
type Story = StoryObj<typeof Button>;

export const 主ボタン: Story = { args: { variant: "primary" } };
export const 副ボタン: Story = { args: { variant: "secondary" } };
export const 処理中: Story = { args: { loading: true } };
