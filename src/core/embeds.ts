import { EmbedBuilder } from "discord.js";

export const Colors = {
  info: 0x5865f2,
  success: 0x57f287,
  warning: 0xfee75c,
  danger: 0xed4245,
} as const;

function buildEmbed(color: number, title: string, description?: string): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(color).setTitle(title);
  return description ? embed.setDescription(description) : embed;
}

export function infoEmbed(title: string, description?: string): EmbedBuilder {
  return buildEmbed(Colors.info, title, description);
}

export function successEmbed(title: string, description?: string): EmbedBuilder {
  return buildEmbed(Colors.success, title, description);
}

export function warningEmbed(title: string, description?: string): EmbedBuilder {
  return buildEmbed(Colors.warning, title, description);
}

export function dangerEmbed(title: string, description?: string): EmbedBuilder {
  return buildEmbed(Colors.danger, title, description);
}

/** Shortens text to at most `max` characters. The default is Discord's embed field limit. */
export function truncate(text: string, max = 1024): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
