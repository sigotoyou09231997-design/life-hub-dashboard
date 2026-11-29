import type { Preview } from "@storybook/react-vite";
import "../src/styles/tokens.css";
import "../src/index.css";
import "../src/styles/theme.css";

const preview: Preview = {
  parameters: { layout: "centered" },
};
export default preview;
