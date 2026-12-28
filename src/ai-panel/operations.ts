export type MarkType = "strong" | "em" | "underline" | "code" | "link";

export interface TextNode {
  type: "text";
  text: string;
  marks?: MarkType[];
  href?: string;
}

export interface ParagraphNode {
  type: "paragraph";
  content: TextNode[];
}

export interface HeadingNode {
  type: "heading";
  level: 1 | 2 | 3 | 4 | 5 | 6;
  content: TextNode[];
}

export interface ListItemNode {
  type: "list_item";
  content: TextNode[];
}

export interface BulletListNode {
  type: "bullet_list";
  items: ListItemNode[];
}

export interface OrderedListNode {
  type: "ordered_list";
  items: ListItemNode[];
}

export interface BlockquoteNode {
  type: "blockquote";
  content: ParagraphNode[];
}

export type ContentNode =
  | TextNode
  | ParagraphNode
  | HeadingNode
  | BulletListNode
  | OrderedListNode
  | BlockquoteNode;

interface BaseOp {
  find: string;
}

export interface ReplaceOp extends BaseOp {
  op: "replace";
  content: ContentNode[];
}

export interface InsertOp extends BaseOp {
  op: "insert";
  position: "before" | "after";
  content: ContentNode[];
}

export interface DeleteOp extends BaseOp {
  op: "delete";
}

export interface FormatOp extends BaseOp {
  op: "format";
  addMark?: MarkType;
  removeMark?: MarkType;
}

export type Operation = ReplaceOp | InsertOp | DeleteOp | FormatOp;

export type OperationType = Operation["op"];

export interface AuraEdit {
  aura_edit?: {
    message?: string;
    operations: Operation[];
  };
}
