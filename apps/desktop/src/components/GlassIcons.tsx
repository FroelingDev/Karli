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
  CalendarBlank,
  CaretDown,
  CaretRight,
  ChalkboardSimple,
  ChartBar,
  ChatCircle,
  ChatCircleDots,
  ChatTeardropText,
  Check,
  CheckCircle,
  CheckSquare,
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
  Equals,
  Export,
  Eye,
  EyeSlash,
  FileText,
  FilmStrip,
  Fingerprint,
  FloppyDisk,
  GearSix,
  Globe,
  HardDrives,
  Heart,
  Image,
  Keyboard,
  Lightning,
  LinkSimple,
  ListBullets,
  LockSimple,
  MagnifyingGlass,
  NotePencil,
  Palette,
  Paperclip,
  PencilSimple,
  Play,
  Plus,
  PlusSquare,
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
  SquaresFour,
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
  defaultWeight: IconWeight = "light",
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
      <PushPin size={size} weight={filled ? "fill" : "light"} />
    </span>
  );
}

/* Muse-like thin outline icons (Phosphor `light`). Fill only for active badges. */
export const BrandGlassIcon = wrapPhosphor(Sparkle, 20, "light");
export const CharacterGlassIcon = wrapPhosphor(PawPrint, 15, "light");
export const PlusGlassIcon = wrapPhosphor(Plus, 16, "light");
export const SearchGlassIcon = wrapPhosphor(MagnifyingGlass, 16, "light");
export const NewChatGlassIcon = wrapPhosphor(NotePencil, 16, "light");
export const ThreadGlassIcon = wrapPhosphor(ChatCircle, 16, "light");
export const ScheduleGlassIcon = wrapPhosphor(Clock, 16, "light");
export const PluginsGlassIcon = wrapPhosphor(PuzzlePiece, 16, "light");
export const ChannelGlassIcon = wrapPhosphor(Broadcast, 16, "light");
export const ShieldCheckGlassIcon = wrapPhosphor(ShieldCheck, 18, "light");
export const ShieldGlassIcon = wrapPhosphor(Shield, 18, "light");
export const SettingsGlassIcon = wrapPhosphor(GearSix, 16, "light");
export const SlidersGlassIcon = wrapPhosphor(SlidersHorizontal, 18, "light");
export const ArtifactGlassIcon = wrapPhosphor(Stack, 16, "light");
export const SpaceGlassIcon = wrapPhosphor(HardDrives, 16, "light");
export const PreviewGlassIcon = wrapPhosphor(Eye, 15, "light");
export const CodeGlassIcon = wrapPhosphor(Code, 15, "light");
export const CloseGlassIcon = wrapPhosphor(X, 16, "light");
export const BackGlassIcon = wrapPhosphor(ArrowLeft, 16, "light");
export const ReplyGlassIcon = wrapPhosphor(ArrowBendUpLeft, 15, "light");
export const MoreDotsGlassIcon = wrapPhosphor(DotsThree, 16, "regular");
export const ReactGlassIcon = wrapPhosphor(Smiley, 15, "light");
export const QuoteBubbleGlassIcon = wrapPhosphor(ChatCircleDots, 15, "light");
export const SidebarToggleGlassIcon = wrapPhosphor(SidebarSimple, 15, "light");
export const SendGlassIcon = wrapPhosphor(ArrowUp, 16, "regular");
export const ServerGlassIcon = wrapPhosphor(HardDrives, 15, "light");
export const ConsoleGlassIcon = wrapPhosphor(Terminal, 16, "light");
export const DesktopGlassIcon = wrapPhosphor(Desktop, 16, "light");
export const ShareGlassIcon = wrapPhosphor(Export, 15, "light");
export const CopyGlassIcon = wrapPhosphor(Copy, 15, "light");
export const FileAttachGlassIcon = wrapPhosphor(Paperclip, 15, "light");
export const ChangelogGlassIcon = wrapPhosphor(Article, 16, "light");
export const SupportGlassIcon = wrapPhosphor(Question, 16, "light");
export const IosAppGlassIcon = wrapPhosphor(DeviceMobile, 16, "light");
export const SignOutGlassIcon = wrapPhosphor(SignOut, 16, "light");
export const ProfileGlassIcon = wrapPhosphor(UserCircle, 16, "light");
export const PlayGlassIcon = wrapPhosphor(Play, 15, "fill");
export const TrashGlassIcon = wrapPhosphor(Trash, 15, "light");
export const PrimaryTierGlassIcon = wrapPhosphor(Lightning, 20, "light");
export const SecondaryTierGlassIcon = wrapPhosphor(Star, 20, "light");
export const TertiaryTierGlassIcon = wrapPhosphor(Shield, 20, "light");
export const StarBadgeGlassIcon = wrapPhosphor(Star, 11, "fill");
export const CheckGlassIcon = wrapPhosphor(Check, 15, "regular");
export const SaveGlassIcon = wrapPhosphor(FloppyDisk, 16, "light");
export const ResetGlassIcon = wrapPhosphor(ArrowCounterClockwise, 16, "light");
export const CompassGlassIcon = wrapPhosphor(Compass, 16, "light");
export const DropdownGlassIcon = wrapPhosphor(CaretDown, 13, "light");
export const ArchiveGlassIcon = wrapPhosphor(Archive, 15, "light");
export const RenameGlassIcon = wrapPhosphor(PencilSimple, 15, "light");
export const DocsGlassIcon = wrapPhosphor(FileText, 18, "light");
export const SlidesGlassIcon = wrapPhosphor(PresentationChart, 18, "light");
export const SheetsGlassIcon = wrapPhosphor(Table, 18, "light");
export const DesignGlassIcon = wrapPhosphor(Palette, 18, "light");
export const DataGlassIcon = wrapPhosphor(ChartBar, 18, "light");
export const WhiteboardGlassIcon = wrapPhosphor(ChalkboardSimple, 18, "light");
export const AppGlassIcon = wrapPhosphor(AppWindow, 18, "light");
export const UsersGlassIcon = wrapPhosphor(UsersThree, 16, "light");
export const UserPlusGlassIcon = wrapPhosphor(UserPlus, 15, "light");
export const SplitViewGlassIcon = wrapPhosphor(Columns, 15, "light");
export const ExpandGlassIcon = wrapPhosphor(ArrowsOutSimple, 15, "light");
export const CollapseGlassIcon = wrapPhosphor(ArrowsInSimple, 15, "light");
export const DownloadGlassIcon = wrapPhosphor(DownloadSimple, 15, "light");
export const LinkGlassIcon = wrapPhosphor(LinkSimple, 15, "light");
export const ListBulletsGlassIcon = wrapPhosphor(ListBullets, 16, "light");
export const FingerprintGlassIcon = wrapPhosphor(Fingerprint, 17, "light");
export const HeartFilledGlassIcon = wrapPhosphor(Heart, 13, "fill");
export const BoltBadgeGlassIcon = wrapPhosphor(Lightning, 9, "fill");
export const GlobeGlassIcon = wrapPhosphor(Globe, 15, "light");
export const CommentGlassIcon = wrapPhosphor(ChatTeardropText, 15, "light");
export const HistoryGlassIcon = wrapPhosphor(ClockCounterClockwise, 15, "light");
export const VideoGlassIcon = wrapPhosphor(FilmStrip, 18, "light");
export const LockGlassIcon = wrapPhosphor(LockSimple, 14, "light");
export const SwatchesGlassIcon = wrapPhosphor(Swatches, 16, "light");
export const ImageGlassIcon = wrapPhosphor(Image, 16, "light");
export const UploadGlassIcon = wrapPhosphor(UploadSimple, 16, "light");
export const EyeSlashGlassIcon = wrapPhosphor(EyeSlash, 15, "light");
export const MailGlassIcon = wrapPhosphor(EnvelopeSimple, 20, "light");
export const ArrowRightGlassIcon = wrapPhosphor(ArrowRight, 15, "regular");
export const MenuEqualsGlassIcon = wrapPhosphor(Equals, 20, "light");
export const LibraryGridGlassIcon = wrapPhosphor(SquaresFour, 20, "light");
export const TasksCheckGlassIcon = wrapPhosphor(CheckSquare, 20, "light");
export const PlusSquareGlassIcon = wrapPhosphor(PlusSquare, 20, "light");
export const KeyboardGlassIcon = wrapPhosphor(Keyboard, 16, "light");
export const CaretRightGlassIcon = wrapPhosphor(CaretRight, 13, "light");
export const CheckCircleGlassIcon = wrapPhosphor(CheckCircle, 17, "light");
export const CalendarGlassIcon = wrapPhosphor(CalendarBlank, 16, "light");
