{
  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs?ref=nixos-26.11";
    nixpkgs-unstable.url = "github:nixos/nixpkgs?ref=nixos-unstable";
    playwright = {
      url = "github:pietdevries94/playwright-web-flake/1.66.0";
      # Build the browsers against this repo's nixpkgs (26.11) so their
      # interpreter/glibc matches the rest of the shell. Without this the
      # pinned flake's older unstable glibc mismatches newer system libs.
      inputs.nixpkgs.follows = "nixpkgs";
    };
    mk = {
      url = "github:x0k/mk";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };
  outputs =
    {
      self,
      nixpkgs,
      nixpkgs-unstable,
      mk,
      playwright,
    }:
    let
      system = "x86_64-linux";
      overlay = final: prev: {
        inherit (playwright.packages.${system}) playwright-test playwright-driver;
      };
      pkgs = import nixpkgs {
        inherit system;
        overlays = [ overlay ];
      };
      unstablePkgs = import nixpkgs-unstable {
        inherit system;
      };
    in
    {
      devShells.${system} = {
        default = pkgs.mkShell {
          nativeBuildInputs = [
            pkgs.playwright-driver.browsers
          ];
          buildInputs = [
            mk.packages.${system}.default
            pkgs.nodejs_26
            pkgs.pnpm
          ];
          shellHook = ''
            export PLAYWRIGHT_BROWSERS_PATH=${pkgs.playwright-driver.browsers}
            # Playwright browsers are fully patchelfed against this shell's
            # closures; an inherited LD_LIBRARY_PATH (e.g. from the desktop
            # session or stdenv) would shadow their libraries with
            # incompatible ones and break chromium launches.
            unset LD_LIBRARY_PATH
            source <(COMPLETE=''${SHELL##*/} mk)
          '';
        };
      };
    };
}
