import * as React from "react";
import {
  AppWindow,
  Archive,
  ArrowBendUpLeft,
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowRight,
  ArrowsInSimple,
  ArrowsOutSimple,
  ArrowUp,
  Article,
  Broadcast,
  CaretDown,
  ChalkboardSimple,
  ChartBar,
  ChatCircle,
  ChatCircleDots,
  ChatTeardropText,
  Check,
  Clock,
  ClockCounterClockwise,
  Code,
  Columns,
  Compass,
  Copy,
  Desktop,
  DeviceMobile,
  DotsThree,
  DownloadSimple,
  EnvelopeSimple,
  Export,
  Eye,
  EyeSlash,
  FileText,
  FilmStrip,
  FloppyDisk,
  GearSix,
  Globe,
  HardDrives,
  Image,
  Lightning,
  LinkSimple,
  LockSimple,
  MagnifyingGlass,
  NotePencil,
  Palette,
  Paperclip,
  PencilSimple,
  Play,
  Plus,
  PresentationChart,
  PushPin,
  PuzzlePiece,
  Question,
  Shield,
  ShieldCheck,
  SidebarSimple,
  SignOut,
  SlidersHorizontal,
  PawPrint,
  Smiley,
  Sparkle,
  Stack,
  Star,
  Swatches,
  Table,
  Terminal,
  Trash,
  UploadSimple,
  UserCircle,
  UserPlus,
  UsersThree,
  X,
  type Icon as PhosphorIcon,
  type IconWeight,
} from "@phosphor-icons/react";

export interface GlassIconProps {
  size?: number;
  className?: string;
  weight?: IconWeight;
}

function wrapPhosphor(
  Icon: PhosphorIcon,
  defaultSize = 16,
  defaultWeight: IconWeight = "regular",
): React.FC<GlassIconProps> {
  return function WrappedPhosphorIcon({
    size = defaultSize,
    className,
    weight = defaultWeight,
  }: GlassIconProps) {
    return (
      <span
        className={className ? `karli-glass-icon ${className}` : "karli-glass-icon"}
        aria-hidden="true"
      >
        <Icon size={size} weight={weight} />
      </span>
    );
  };
}

/** Angled pushpin / thumbtack icon supporting outline (Pin) and filled (Pinned) states. */
export function PinGlassIcon({
  size = 15,
  className,
  filled = false,
}: GlassIconProps & { filled?: boolean }): React.ReactElement {
  return (
    <span
      className={className ? `karli-glass-icon ${className}` : "karli-glass-icon"}
      aria-hidden="true"
    >
      <PushPin size={size} weight={filled ? "fill" : "regular"} />
    </span>
  );
}

export const BrandGlassIcon = wrapPhosphor(Sparkle, 20, "fill");
export const CharacterGlassIcon = wrapPhosphor(PawPrint, 15, "regular");
export const PlusGlassIcon = wrapPhosphor(Plus, 16, "regular");
export const SearchGlassIcon = wrapPhosphor(MagnifyingGlass, 16, "regular");
export const NewChatGlassIcon = wrapPhosphor(NotePencil, 16, "regular");
export const ThreadGlassIcon = wrapPhosphor(ChatCircle, 16, "regular");
export const ScheduleGlassIcon = wrapPhosphor(Clock, 16, "regular");
export const PluginsGlassIcon = wrapPhosphor(PuzzlePiece, 16, "regular");
export const ChannelGlassIcon = wrapPhosphor(Broadcast, 16, "regular");
export const ShieldCheckGlassIcon = wrapPhosphor(ShieldCheck, 18, "regular");
export const ShieldGlassIcon = wrapPhosphor(Shield, 18, "regular");
export const SettingsGlassIcon = wrapPhosphor(GearSix, 16, "regular");
export const SlidersGlassIcon = wrapPhosphor(SlidersHorizontal, 18, "regular");
export const ArtifactGlassIcon = wrapPhosphor(Stack, 16, "regular");
export const PreviewGlassIcon = wrapPhosphor(Eye, 15, "regular");
export const CodeGlassIcon = wrapPhosphor(Code, 15, "regular");
export const CloseGlassIcon = wrapPhosphor(X, 16, "regular");
export const BackGlassIcon = wrapPhosphor(ArrowLeft, 16, "regular");
export const ReplyGlassIcon = wrapPhosphor(ArrowBendUpLeft, 15, "regular");
export const MoreDotsGlassIcon = wrapPhosphor(DotsThree, 16, "bold");
export const ReactGlassIcon = wrapPhosphor(Smiley, 15, "regular");
export const QuoteBubbleGlassIcon = wrapPhosphor(ChatCircleDots, 15, "regular");
export const SidebarToggleGlassIcon = wrapPhosphor(SidebarSimple, 15, "regular");
export const SendGlassIcon = wrapPhosphor(ArrowUp, 16, "bold");
export const ServerGlassIcon = wrapPhosphor(HardDrives, 15, "regular");
export const ConsoleGlassIcon = wrapPhosphor(Terminal, 16, "regular");
export const DesktopGlassIcon = wrapPhosphor(Desktop, 16, "regular");
export const ShareGlassIcon = wrapPhosphor(Export, 15, "regular");
export const CopyGlassIcon = wrapPhosphor(Copy, 15, "regular");
export const FileAttachGlassIcon = wrapPhosphor(Paperclip, 15, "regular");
export const ChangelogGlassIcon = wrapPhosphor(Article, 16, "regular");
export const SupportGlassIcon = wrapPhosphor(Question, 16, "regular");
export const IosAppGlassIcon = wrapPhosphor(DeviceMobile, 16, "regular");
export const SignOutGlassIcon = wrapPhosphor(SignOut, 16, "regular");
export const ProfileGlassIcon = wrapPhosphor(UserCircle, 16, "regular");
export const PlayGlassIcon = wrapPhosphor(Play, 15, "fill");
export const TrashGlassIcon = wrapPhosphor(Trash, 15, "regular");
export const PrimaryTierGlassIcon = wrapPhosphor(Lightning, 20, "regular");
export const SecondaryTierGlassIcon = wrapPhosphor(Star, 20, "regular");
export const TertiaryTierGlassIcon = wrapPhosphor(Shield, 20, "regular");
export const StarBadgeGlassIcon = wrapPhosphor(Star, 11, "fill");
export const CheckGlassIcon = wrapPhosphor(Check, 15, "bold");
export const SaveGlassIcon = wrapPhosphor(FloppyDisk, 16, "regular");
export const ResetGlassIcon = wrapPhosphor(ArrowCounterClockwise, 16, "regular");
export const CompassGlassIcon = wrapPhosphor(Compass, 16, "regular");
export const DropdownGlassIcon = wrapPhosphor(CaretDown, 13, "regular");
export const ArchiveGlassIcon = wrapPhosphor(Archive, 15, "regular");
export const RenameGlassIcon = wrapPhosphor(PencilSimple, 15, "regular");
export const DocsGlassIcon = wrapPhosphor(FileText, 18, "regular");
export const SlidesGlassIcon = wrapPhosphor(PresentationChart, 18, "regular");
export const SheetsGlassIcon = wrapPhosphor(Table, 18, "regular");
export const DesignGlassIcon = wrapPhosphor(Palette, 18, "regular");
export const DataGlassIcon = wrapPhosphor(ChartBar, 18, "regular");
export const WhiteboardGlassIcon = wrapPhosphor(ChalkboardSimple, 18, "regular");
export const AppGlassIcon = wrapPhosphor(AppWindow, 18, "regular");
export const UsersGlassIcon = wrapPhosphor(UsersThree, 16, "regular");
export const UserPlusGlassIcon = wrapPhosphor(UserPlus, 15, "regular");
export const SplitViewGlassIcon = wrapPhosphor(Columns, 15, "regular");
export const ExpandGlassIcon = wrapPhosphor(ArrowsOutSimple, 15, "regular");
export const CollapseGlassIcon = wrapPhosphor(ArrowsInSimple, 15, "regular");
export const DownloadGlassIcon = wrapPhosphor(DownloadSimple, 15, "regular");
export const LinkGlassIcon = wrapPhosphor(LinkSimple, 15, "regular");
export const GlobeGlassIcon = wrapPhosphor(Globe, 15, "regular");
export const CommentGlassIcon = wrapPhosphor(ChatTeardropText, 15, "regular");
export const HistoryGlassIcon = wrapPhosphor(ClockCounterClockwise, 15, "regular");
export const VideoGlassIcon = wrapPhosphor(FilmStrip, 18, "regular");
export const LockGlassIcon = wrapPhosphor(LockSimple, 14, "regular");
export const SwatchesGlassIcon = wrapPhosphor(Swatches, 16, "regular");
export const ImageGlassIcon = wrapPhosphor(Image, 16, "regular");
export const UploadGlassIcon = wrapPhosphor(UploadSimple, 16, "regular");
export const EyeSlashGlassIcon = wrapPhosphor(EyeSlash, 15, "regular");
export const MailGlassIcon = wrapPhosphor(EnvelopeSimple, 20, "regular");
export const ArrowRightGlassIcon = wrapPhosphor(ArrowRight, 15, "bold");
