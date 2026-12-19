import { Node } from "@tiptap/core";
// src/text.ts
/**
* This extension allows you to create text nodes.
* @see https://www.tiptap.dev/api/nodes/text
*/
const Text = Node.create({
	name: "text",
	group: "inline",
	parseMarkdown: (token) => {
		return {
			type: "text",
			text: token.text || ""
		};
	},
	renderMarkdown: (node) => node.text || ""
});
// src/index.ts
var src_default = Text;
export { Text, src_default as default };

//# sourceMappingURL=index.js.map